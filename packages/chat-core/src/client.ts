"use client";

import type { BaseEvent, Message, ResumeEntry } from "@ag-ui/core";
import type { Task, TaskRun } from "@introspection-sdk/types";
export { transcriptMessages, workspaceKey } from "./transcript";

interface RunMeta {
  task: Task | null;
  run: TaskRun;
}

type StreamRecord =
  | { kind: "meta"; task: Task | null; run: TaskRun }
  | { kind: "event"; event: BaseEvent }
  | { kind: "error"; message: string };

async function apiResponse(input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (response.ok) return response;
  if (response.status === 401 && typeof window !== "undefined") {
    const next = `${window.location.pathname}${window.location.search}`;
    window.location.assign(`/auth?next=${encodeURIComponent(next)}`);
    throw new Error("Authentication required");
  }
  throw new Error((await response.text()) || `Request failed (${response.status})`);
}

export async function listTasks(targetKey: string): Promise<Task[]> {
  const response = await apiResponse(`/api/introspection/tasks?targetKey=${encodeURIComponent(targetKey)}`);
  return response.json() as Promise<Task[]>;
}

export async function loadTask(targetKey: string, taskId: string): Promise<{ task: Task; messages: Message[] }> {
  const query = new URLSearchParams({ targetKey, taskId });
  const response = await apiResponse(`/api/introspection/task?${query}`);
  return response.json() as Promise<{ task: Task; messages: Message[] }>;
}

export async function archiveTask(targetKey: string, taskId: string): Promise<void> {
  const query = new URLSearchParams({ targetKey, taskId });
  await apiResponse(`/api/introspection/task?${query}`, { method: "DELETE" });
}

export async function cancelRun(targetKey: string, taskId: string, runId: string): Promise<void> {
  await apiResponse("/api/introspection/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetKey, taskId, runId }),
  });
}

export class RouteRunHandle {
  private readonly controller: AbortController;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private readonly decoder = new TextDecoder();
  private buffer = "";
  private done = false;
  private decoderFlushed = false;
  readonly ready: Promise<RunMeta>;

  constructor(response: Promise<Response>, controller = new AbortController()) {
    this.controller = controller;
    this.ready = this.initialize(response);
  }

  private async initialize(responsePromise: Promise<Response>): Promise<RunMeta> {
    const response = await responsePromise;
    if (!response.body) throw new Error("Run stream returned no body");
    this.reader = response.body.getReader();
    const first = await this.readRecord();
    if (!first || first.kind !== "meta") throw new Error("Run stream returned no metadata");
    return { task: first.task, run: first.run };
  }

  async *stream(signal?: AbortSignal): AsyncIterable<BaseEvent> {
    const meta = await this.ready;
    const abort = () => this.controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    let exhausted = false;
    let started = false;
    let terminal = false;
    const beforeStart: BaseEvent[] = [];
    const syntheticStart = {
      type: "RUN_STARTED",
      threadId: meta.run.task_id,
      runId: meta.run.id,
    } as BaseEvent;
    try {
      for (;;) {
        const record = await this.readRecord();
        if (!record) {
          if (!started && beforeStart.length) {
            yield syntheticStart;
            yield* beforeStart;
          }
          if (!terminal) throw new Error("Run stream disconnected before completion");
          exhausted = true;
          return;
        }
        if (record.kind === "error") throw new Error(record.message);
        if (record.kind !== "event") continue;
        const event = record.event;
        if (event.type === "RUN_FINISHED" || event.type === "RUN_ERROR") terminal = true;
        if (!started && event.type === "CUSTOM") {
          beforeStart.push(event);
          continue;
        }
        if (!started) {
          started = true;
          if (event.type === "RUN_STARTED") yield event;
          else yield syntheticStart;
          yield* beforeStart;
          if (event.type !== "RUN_STARTED") yield event;
          continue;
        }
        yield event;
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      if (!exhausted) this.abort();
    }
  }

  abort(): void {
    this.controller.abort();
    void this.reader?.cancel().catch(() => undefined);
  }

  private async readRecord(): Promise<StreamRecord | null> {
    for (;;) {
      const newline = this.buffer.indexOf("\n");
      if (newline >= 0) {
        const line = this.buffer.slice(0, newline);
        this.buffer = this.buffer.slice(newline + 1);
        if (!line.trim()) continue;
        return JSON.parse(line) as StreamRecord;
      }
      if (this.done || !this.reader) {
        const tail = this.buffer.trim();
        this.buffer = "";
        return tail ? JSON.parse(tail) as StreamRecord : null;
      }
      const chunk = await this.reader.read();
      this.done = chunk.done;
      if (chunk.value) this.buffer += this.decoder.decode(chunk.value, { stream: !chunk.done });
      if (chunk.done && !this.decoderFlushed) {
        this.buffer += this.decoder.decode();
        this.decoderFlushed = true;
      }
    }
  }
}

export function startRun(input: {
  targetKey: string;
  taskId?: string;
  prompt?: string;
  title?: string;
  operationId?: string;
  clientMessageId?: string;
  resume?: ResumeEntry[];
}): RouteRunHandle {
  const controller = new AbortController();
  const response = apiResponse("/api/introspection/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: controller.signal,
  });
  const handle = new RouteRunHandle(response, controller);
  handle.ready.catch(() => controller.abort());
  return handle;
}

export function attachRun(targetKey: string, taskId: string, runId: string): RouteRunHandle {
  const query = new URLSearchParams({ targetKey, taskId, runId });
  const controller = new AbortController();
  return new RouteRunHandle(apiResponse(`/api/introspection/run?${query}`, { signal: controller.signal }), controller);
}
