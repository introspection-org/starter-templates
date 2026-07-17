import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@ag-ui/core";
import type { Task } from "@introspection-sdk/types";

const mocks = vi.hoisted(() => ({
  attachRun: vi.fn(),
  cancelRun: vi.fn(),
  loadTask: vi.fn(),
  startRun: vi.fn(),
}));

vi.mock("./client", async (importOriginal) => ({
  ...await importOriginal<typeof import("./client")>(),
  ...mocks,
}));

import { RouteRunHandle } from "./client";
import { AgentChatSession } from "./session";

function task(status: string, activeRunId: string | null): Task {
  return {
    id: "task-1",
    status,
    title: "Test chat",
    updated_at: "2026-07-17T00:00:00Z",
    metadata: {
      starter_template: { workspace_key: "agent" },
      active_run_id: activeRunId,
    },
  } as unknown as Task;
}

function handle(events: object[], createdTask: Task | null = null): RouteRunHandle {
  const records = [
    { kind: "meta", task: createdTask, run: { id: "run-1", task_id: "task-1", status: "running" } },
    ...events.map((event) => ({ kind: "event", event })),
  ];
  return new RouteRunHandle(Promise.resolve(new Response(records.map((record) => JSON.stringify(record)).join("\n"))));
}

function delayedHandle(createdTask: Task): RouteRunHandle {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`${JSON.stringify({
        kind: "meta",
        task: createdTask,
        run: { id: "run-1", task_id: "task-1", status: "running" },
      })}\n`));
      controller.enqueue(encoder.encode(`${JSON.stringify({
        kind: "event",
        event: { type: "RUN_STARTED", threadId: "task-1", runId: "run-1" },
      })}\n`));
    },
  });
  return new RouteRunHandle(Promise.resolve(new Response(stream)));
}

const successfulEvents = [
  { type: "RUN_STARTED", threadId: "task-1", runId: "run-1" },
  { type: "TEXT_MESSAGE_START", messageId: "assistant-1", role: "assistant" },
  { type: "TEXT_MESSAGE_CONTENT", messageId: "assistant-1", delta: "Complete answer" },
  { type: "TEXT_MESSAGE_END", messageId: "assistant-1" },
  { type: "RUN_FINISHED", threadId: "task-1", runId: "run-1", outcome: { type: "success" } },
];

async function waitFor(check: () => boolean): Promise<void> {
  for (let index = 0; index < 100; index += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition was not reached");
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AgentChatSession recovery", () => {
  it("keeps streamed output when transcript ingestion is temporarily behind", async () => {
    const created = task("running", "run-1");
    mocks.startRun.mockReturnValue(handle(successfulEvents, created));
    mocks.loadTask.mockResolvedValue({
      task: task("running", "run-1"),
      messages: [{ id: "user-1", role: "user", content: "Question" }] satisfies Message[],
    });
    const session = new AgentChatSession("agent");

    await session.start("Question", "Question");
    await waitFor(() => session.getSnapshot().status === "idle" && session.getSnapshot().runId === null);

    expect(session.getSnapshot().messages.map((message) => message.content)).toContain("Complete answer");
    expect(session.getSnapshot().runId).toBeNull();
    session.dispose();
  });

  it("keeps streamed output when ingestion has the same messages but partial content", async () => {
    const created = task("running", "run-1");
    mocks.startRun.mockReturnValue(handle(successfulEvents, created));
    mocks.loadTask.mockResolvedValue({
      task: task("completed", null),
      messages: [
        { id: "user-1", role: "user", content: "Question" },
        { id: "assistant-1", role: "assistant", content: "Complete" },
      ] satisfies Message[],
    });
    const session = new AgentChatSession("agent");

    await session.start("Question", "Question");
    await waitFor(() => session.getSnapshot().status === "idle" && session.getSnapshot().runId === null);

    expect(session.getSnapshot().messages.at(-1)?.content).toBe("Complete answer");
    session.dispose();
  });

  it("surfaces a dropped stream and reconnects without losing the conversation", async () => {
    const running = task("running", "run-1");
    const userMessage = { id: "user-1", role: "user", content: "Question" } satisfies Message;
    mocks.loadTask
      .mockResolvedValueOnce({ task: running, messages: [userMessage] })
      .mockResolvedValueOnce({
        task: task("completed", null),
        messages: [userMessage, { id: "assistant-1", role: "assistant", content: "Complete answer" }],
      });
    mocks.attachRun
      .mockReturnValueOnce(handle([
        { type: "RUN_STARTED", threadId: "task-1", runId: "run-1" },
        { type: "TEXT_MESSAGE_START", messageId: "assistant-1", role: "assistant" },
      ]))
      .mockReturnValueOnce(handle(successfulEvents));
    const session = new AgentChatSession("agent");

    await session.hydrate(running);
    await waitFor(() => session.getSnapshot().status === "error");
    expect(session.getSnapshot().error).toContain("disconnected before completion");

    await session.reconnect();
    await waitFor(() => session.getSnapshot().status === "idle" && session.getSnapshot().runId === null);
    expect(session.getSnapshot().messages.map((message) => message.content)).toEqual(["Question", "Complete answer"]);
    session.dispose();
  });

  it("cancels the exact active run and leaves the session reusable", async () => {
    const running = task("running", "run-1");
    mocks.startRun.mockReturnValue(delayedHandle(running));
    mocks.cancelRun.mockResolvedValue(undefined);
    const session = new AgentChatSession("agent");

    await session.start("Question", "Question");
    await waitFor(() => session.getSnapshot().status === "thinking");
    await session.cancel();

    expect(mocks.cancelRun).toHaveBeenCalledWith("agent", "task-1", "run-1");
    expect(session.getSnapshot()).toMatchObject({ status: "idle", runId: null, error: null });
    session.dispose();
  });
});
