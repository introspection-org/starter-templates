import { describe, expect, it } from "vitest";
import type { ConversationItem, Task } from "@introspection-sdk/types";
import { RouteRunHandle, transcriptMessages, workspaceKey } from "./client";

describe("transcriptMessages", () => {
  it("turns conversation input and output into AG-UI messages", () => {
    const items = [{
      id: "turn-1",
      response_id: "response-1",
      input_messages: [{ role: "user", parts: [{ type: "text", content: "Hello" }] }],
      output_message: { role: "assistant", parts: [
        { type: "text", content: "Hi there" },
        { type: "tool_call", id: "call-1", name: "shell", arguments: { command: "pwd" } },
      ] },
    }] as unknown as ConversationItem[];

    expect(transcriptMessages(items)).toEqual([
      { id: "turn-1:input:0:user", role: "user", content: "Hello" },
      {
        id: "response-1:assistant",
        role: "assistant",
        content: "Hi there",
        toolCalls: [{ id: "call-1", type: "function", function: { name: "shell", arguments: '{"command":"pwd"}' } }],
      },
    ]);
  });

  it("does not duplicate cumulative input history", () => {
    const items = [
      {
        id: "turn-1",
        input_messages: [{ role: "user", parts: [{ type: "text", content: "First" }] }],
        output_message: { role: "assistant", parts: [{ type: "text", content: "One" }] },
      },
      {
        id: "turn-2",
        input_messages: [
          { role: "user", parts: [{ type: "text", content: "First" }] },
          { role: "user", parts: [{ type: "text", content: "Second" }] },
        ],
        output_message: { role: "assistant", parts: [{ type: "text", content: "Two" }] },
      },
    ] as unknown as ConversationItem[];

    expect(transcriptMessages(items).map((message) => message.content)).toEqual(["First", "One", "Second", "Two"]);
  });

  it("orders items chronologically when the API returns newest first", () => {
    const items = [
      {
        id: "turn-2",
        created_at: "2026-07-17T12:01:00Z",
        input_messages: [{ role: "user", parts: [{ type: "text", content: "Second" }] }],
        output_message: { role: "assistant", parts: [{ type: "text", content: "Two" }] },
      },
      {
        id: "turn-1",
        created_at: "2026-07-17T12:00:00Z",
        input_messages: [{ role: "user", parts: [{ type: "text", content: "First" }] }],
        output_message: { role: "assistant", parts: [{ type: "text", content: "One" }] },
      },
    ] as unknown as ConversationItem[];

    expect(transcriptMessages(items).map((message) => message.content)).toEqual(["First", "One", "Second", "Two"]);
  });
});

describe("workspaceKey", () => {
  it("uses only the server-authored starter template namespace", () => {
    const task = { metadata: { starter_template: { workspace_key: "coding" } } } as unknown as Task;
    expect(workspaceKey(task)).toBe("coding");
    expect(workspaceKey({ metadata: { workspace_key: "wrong" } } as unknown as Task)).toBeNull();
  });
});

describe("RouteRunHandle", () => {
  it("moves pre-start lifecycle events behind RUN_STARTED", async () => {
    const records = [
      { kind: "meta", task: null, run: { id: "run-1", task_id: "task-1", status: "running" } },
      { kind: "event", event: { type: "CUSTOM", name: "run_lifecycle", value: { phase: "queued" } } },
      { kind: "event", event: { type: "RUN_STARTED", threadId: "task-1", runId: "run-1" } },
      { kind: "event", event: { type: "TEXT_MESSAGE_START", messageId: "message-1", role: "assistant" } },
      { kind: "event", event: { type: "RUN_FINISHED", threadId: "task-1", runId: "run-1" } },
    ];
    const response = new Response(records.map((record) => JSON.stringify(record)).join("\n") + "\n");
    const handle = new RouteRunHandle(Promise.resolve(response));

    const events = [];
    for await (const event of handle.stream()) events.push(event);

    expect(events.map((event) => event.type)).toEqual(["RUN_STARTED", "CUSTOM", "TEXT_MESSAGE_START", "RUN_FINISHED"]);
  });

  it("synthesizes RUN_STARTED when an attach begins after it", async () => {
    const records = [
      { kind: "meta", task: null, run: { id: "run-1", task_id: "task-1", status: "running" } },
      { kind: "event", event: { type: "TEXT_MESSAGE_START", messageId: "message-1", role: "assistant" } },
      { kind: "event", event: { type: "RUN_FINISHED", threadId: "task-1", runId: "run-1" } },
    ];
    const response = new Response(records.map((record) => JSON.stringify(record)).join("\n") + "\n");
    const handle = new RouteRunHandle(Promise.resolve(response));

    const events = [];
    for await (const event of handle.stream()) events.push(event);

    expect(events.map((event) => event.type)).toEqual(["RUN_STARTED", "TEXT_MESSAGE_START", "RUN_FINISHED"]);
  });

  it("rejects a stream that ends before a terminal event", async () => {
    const records = [
      { kind: "meta", task: null, run: { id: "run-1", task_id: "task-1", status: "running" } },
      { kind: "event", event: { type: "TEXT_MESSAGE_START", messageId: "message-1", role: "assistant" } },
    ];
    const handle = new RouteRunHandle(Promise.resolve(new Response(records.map((record) => JSON.stringify(record)).join("\n"))));

    await expect(async () => {
      for await (const event of handle.stream()) void event;
    }).rejects.toThrow("disconnected before completion");
  });
});
