"use client";

import { AbstractAgent, type AgentSubscriber } from "@ag-ui/client";
import { InterruptSchema, type BaseEvent, type Interrupt, type Message, type ResumeEntry, type RunAgentInput } from "@ag-ui/core";
import type { Task } from "@introspection-sdk/types";
import { Observable } from "rxjs";
import { createStore } from "zustand/vanilla";
import { buildResumeArray } from "@ag-ui/client";
import { attachRun, cancelRun, loadTask, RouteRunHandle, startRun } from "./client";
import type { ChatSessionSnapshot } from "./types";

const ATTACHABLE_TASK_STATUSES = new Set(["pending", "queued", "scheduled", "running", "awaiting_user"]);

class SdkAgent extends AbstractAgent {
  private handle: RouteRunHandle | null = null;
  private abort = new AbortController();

  constructor() {
    super({ description: "Introspection agent" });
  }

  attach(handle: RouteRunHandle): void {
    this.abort.abort();
    this.abort = new AbortController();
    this.handle = handle;
  }

  run(input: RunAgentInput): Observable<BaseEvent> {
    void input;
    return new Observable((subscriber) => {
      const handle = this.handle;
      if (!handle) {
        subscriber.error(new Error("No Introspection run is attached"));
        return;
      }
      const controller = this.abort;
      void (async () => {
        try {
          for await (const event of handle.stream(controller.signal)) {
            subscriber.next(event as BaseEvent);
          }
          subscriber.complete();
        } catch (error) {
          if (controller.signal.aborted) subscriber.complete();
          else subscriber.error(error);
        }
      })();
      return () => controller.abort();
    });
  }

  dispose(): void {
    this.abortRun();
  }

  override abortRun(): void {
    this.abort.abort();
    this.handle?.abort();
  }

  setPendingInterrupts(interrupts: Interrupt[]): void {
    this.pendingInterrupts = interrupts;
  }
}

function pendingInterrupts(task: Task): Interrupt[] {
  const metadata = task.metadata && typeof task.metadata === "object" ? task.metadata : {};
  const value = "pending_interrupts" in metadata ? metadata.pending_interrupts : undefined;
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const result = InterruptSchema.safeParse(candidate);
    return result.success ? [result.data] : [];
  });
}

function activeRunId(task: Task): string | null {
  const metadata = task.metadata && typeof task.metadata === "object" ? task.metadata : {};
  return typeof metadata.active_run_id === "string" ? metadata.active_run_id : null;
}

function isTranscriptAtLeastAsComplete(hydrated: typeof AbstractAgent.prototype.messages, live: typeof AbstractAgent.prototype.messages): boolean {
  if (hydrated.length !== live.length) return hydrated.length > live.length;
  return hydrated.every((message, index) => {
    const current = live[index];
    if (!current || message.role !== current.role) return false;
    const contentComplete = typeof message.content === "string" && typeof current.content === "string"
      ? message.content.startsWith(current.content)
      : JSON.stringify(message.content ?? null) === JSON.stringify(current.content ?? null);
    const currentTools = "toolCalls" in current ? current.toolCalls : undefined;
    const hydratedTools = "toolCalls" in message ? message.toolCalls : undefined;
    const toolsComplete = !currentTools?.length
      || JSON.stringify(hydratedTools) === JSON.stringify(currentTools);
    return contentComplete && toolsComplete;
  });
}

export class AgentChatSession {
  private readonly agent = new SdkAgent();
  readonly store = createStore<ChatSessionSnapshot>(() => ({
    taskId: null,
    runId: null,
    messages: [],
    pendingInterrupts: [],
    status: "idle",
    error: null,
    unread: false,
  }));
  private work: Promise<void> | null = null;
  private hydrating = false;
  private disposed = false;
  private hydratedTaskVersion: string | null = null;

  constructor(readonly targetKey: string, private readonly onTaskChanged?: (targetKey: string) => void) {}

  subscribe = this.store.subscribe;
  getSnapshot = this.store.getState;

  private publish(patch: Partial<ChatSessionSnapshot> = {}): void {
    if (this.disposed) return;
    this.store.setState({
      ...this.getSnapshot(),
      messages: [...this.agent.messages],
      pendingInterrupts: [...this.agent.pendingInterrupts],
      ...patch,
    }, true);
  }

  private addOptimisticUserMessage(prompt: string): string {
    const id = crypto.randomUUID();
    this.agent.addMessage({
      id,
      role: "user",
      content: prompt,
    });
    this.publish({ status: "starting", error: null });
    return id;
  }

  private removeOptimisticMessage(id: string): void {
    this.agent.setMessages(this.agent.messages.filter((message) => message.id !== id));
    this.publish();
  }

  async start(prompt: string, title: string): Promise<Task> {
    if (this.work) throw new Error("This chat is already running");
    const operationId = this.addOptimisticUserMessage(prompt);
    try {
      const handle = startRun({
        targetKey: this.targetKey,
        prompt,
        title: title.slice(0, 80),
        operationId,
      });
      const { task, run } = await handle.ready;
      if (!task) throw new Error("Task creation returned no task");
      this.hydratedTaskVersion = `${task.id}:${task.updated_at}`;
      this.publish({ taskId: task.id, runId: run.id });
      this.onTaskChanged?.(this.targetKey);
      this.attach(handle);
      return task;
    } catch (error) {
      this.removeOptimisticMessage(operationId);
      this.fail(error);
      throw error;
    }
  }

  async send(prompt: string): Promise<void> {
    const taskId = this.getSnapshot().taskId;
    if (!taskId) throw new Error("Chat has not been created yet");
    if (this.work) throw new Error("This chat is already running");
    const clientMessageId = this.addOptimisticUserMessage(prompt);
    try {
      const handle = startRun({
        targetKey: this.targetKey,
        taskId,
        prompt,
        clientMessageId,
      });
      const { run } = await handle.ready;
      this.publish({ runId: run.id });
      this.onTaskChanged?.(this.targetKey);
      this.attach(handle);
    } catch (error) {
      this.removeOptimisticMessage(clientMessageId);
      this.fail(error);
      throw error;
    }
  }

  async hydrate(task: Task, preloaded?: { task: Task; messages: Message[] }): Promise<void> {
    if (this.work || this.hydrating) return;
    const version = `${task.id}:${task.updated_at}`;
    if (this.hydratedTaskVersion === version) return;
    this.hydrating = true;
    this.publish({ taskId: task.id, status: "reconnecting", error: null });
    const listedRunId = activeRunId(task);
    const bufferedHandle = listedRunId && ATTACHABLE_TASK_STATUSES.has(task.status)
      ? attachRun(this.targetKey, task.id, listedRunId)
      : null;
    try {
      const [hydrated] = await Promise.all([
        preloaded ?? loadTask(this.targetKey, task.id),
        bufferedHandle?.ready,
      ]);
      const currentTask = hydrated.task;
      const messages = hydrated.messages;
      this.agent.setMessages(messages);
      this.agent.setPendingInterrupts(pendingInterrupts(currentTask));
      const currentRunId = activeRunId(currentTask);
      this.publish({
        taskId: task.id,
        runId: currentRunId,
        status: currentTask.status === "awaiting_user" ? "awaiting_user" : currentTask.status === "failed" ? "error" : "idle",
        error: currentTask.status === "failed" ? "This task failed" : null,
      });
      this.hydratedTaskVersion = version;
      if (currentRunId && ATTACHABLE_TASK_STATUSES.has(currentTask.status)) {
        const handle = bufferedHandle && currentRunId === listedRunId
          ? bufferedHandle
          : attachRun(this.targetKey, task.id, currentRunId);
        await handle.ready;
        this.attach(handle, true);
      } else {
        bufferedHandle?.abort();
      }
    } catch (error) {
      bufferedHandle?.abort();
      this.fail(error);
    } finally {
      this.hydrating = false;
    }
  }

  async respond(interrupt: Interrupt, response: { status: "resolved"; payload?: unknown } | { status: "cancelled" }): Promise<void> {
    return this.respondAll({ [interrupt.id]: response });
  }

  async respondAll(responses: Record<string, { status: "resolved"; payload?: unknown } | { status: "cancelled" }>): Promise<void> {
    const taskId = this.getSnapshot().taskId;
    if (!taskId) return;
    if (this.work) await this.work;
    if (this.work) return;
    this.publish({ status: "starting", error: null });
    try {
      const resume: ResumeEntry[] = buildResumeArray(this.agent.pendingInterrupts, responses);
      const handle = startRun({ targetKey: this.targetKey, taskId, resume });
      const { run } = await handle.ready;
      this.publish({ runId: run.id });
      this.attach(handle, false, resume);
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }

  async cancel(): Promise<void> {
    const { taskId, runId } = this.getSnapshot();
    if (!taskId || !runId) return;
    try {
      await cancelRun(this.targetKey, taskId, runId);
      const active = this.work;
      this.agent.abortRun();
      await active;
      this.publish({ status: "idle", runId: null });
      this.onTaskChanged?.(this.targetKey);
    } catch (error) {
      this.fail(error);
    }
  }

  async reconnect(): Promise<void> {
    const { taskId, runId } = this.getSnapshot();
    if (!taskId || !runId || this.work) return;
    try {
      const handle = attachRun(this.targetKey, taskId, runId);
      await handle.ready;
      this.attach(handle, true);
    } catch (error) {
      this.fail(error);
    }
  }

  markRead(): void {
    if (this.getSnapshot().unread) this.publish({ unread: false });
  }

  private attach(handle: RouteRunHandle, reconnecting = false, resume?: ResumeEntry[]): void {
    this.agent.attach(handle);
    let terminal = false;
    const subscriber: AgentSubscriber = {
      onRunStartedEvent: () => this.publish({ status: "thinking", error: null }),
      onTextMessageContentEvent: () => this.publish({ status: "streaming" }),
      onToolCallStartEvent: () => this.publish({ status: "streaming" }),
      onMessagesChanged: () => this.publish(),
      onRunFinishedEvent: (params) => {
        terminal = true;
        if (params.outcome === "interrupt") {
          this.publish({ status: "awaiting_user", unread: true });
        } else {
          this.publish({ status: "idle", runId: null, unread: true });
        }
        this.onTaskChanged?.(this.targetKey);
      },
      onRunErrorEvent: ({ event }) => this.fail(new Error(event.message)),
    };
    this.publish({ status: reconnecting ? "reconnecting" : "starting", error: null });
    const current = this.agent.runAgent(resume ? { resume } : {}, subscriber)
      .then(async () => {
        if (terminal) await this.reconcileTranscript();
        this.publish();
      })
      .catch((error) => this.fail(error))
      .finally(() => {
        if (this.work === current) this.work = null;
      });
    this.work = current;
  }

  private async reconcileTranscript(): Promise<void> {
    const taskId = this.getSnapshot().taskId;
    if (!taskId) return;
    try {
      const hydrated = await loadTask(this.targetKey, taskId);
      if (isTranscriptAtLeastAsComplete(hydrated.messages, this.agent.messages)) this.agent.setMessages(hydrated.messages);
      const restoredInterrupts = pendingInterrupts(hydrated.task);
      if (restoredInterrupts.length || hydrated.task.status !== "awaiting_user") {
        this.agent.setPendingInterrupts(restoredInterrupts);
      }
      this.publish({
        runId: hydrated.task.status === "awaiting_user" ? activeRunId(hydrated.task) : null,
        status: hydrated.task.status === "awaiting_user" ? "awaiting_user" : "idle",
      });
    } catch {
      // The streamed state remains usable when telemetry ingestion is briefly delayed.
    }
  }

  private fail(error: unknown): void {
    this.publish({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    });
    if (this.getSnapshot().taskId) this.onTaskChanged?.(this.targetKey);
  }

  dispose(): void {
    this.disposed = true;
    this.agent.dispose();
  }
}
