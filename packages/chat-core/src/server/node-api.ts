import "server-only";

import type { ResumeEntry } from "@ag-ui/core";
import { IntrospectionClient, RunHandle, type Runner } from "@introspection-sdk/introspection-node";
import type { ConversationItem, Task } from "@introspection-sdk/types";
import { transcriptMessages, workspaceKey } from "../transcript";
import type { RuntimeTarget } from "../types";

export interface NodeApiConfig {
  cpUrl: string;
  project?: string;
  token: string;
  targets: RuntimeTarget[];
}

export function nodeApiConfigFromEnv(targets: RuntimeTarget[]): NodeApiConfig {
  const cpUrl = process.env.INTROSPECTION_CP_URL?.trim().replace(/\/+$/, "");
  const project = process.env.INTROSPECTION_PROJECT?.trim();
  const token = process.env.INTROSPECTION_TOKEN?.trim();
  if (!cpUrl || !token) {
    throw new Error("Missing Introspection API-key configuration");
  }
  return { cpUrl, project, token, targets };
}

interface RunnerContext {
  runner: Runner;
  close: () => Promise<void>;
}

const RUNTIME_CACHE_TTL_MS = 60_000;
const runtimeIdCache = new Map<string, { expiresAt: number; value: Promise<string> }>();
const runtimeTargetsCache = new Map<string, { expiresAt: number; value: Promise<RuntimeTarget[]> }>();

function runtimeTargetIcon(runtime: { name: string; slug: string }): RuntimeTarget["icon"] {
  const haystack = `${runtime.slug} ${runtime.name}`.toLowerCase();
  if (/\bmail|email|gmail|inbox\b/.test(haystack)) return "mail";
  if (/\bresearch|search|meeting|notes?\b/.test(haystack)) return "search";
  if (/\bcode|coding|dev|engineer\b/.test(haystack)) return "code";
  return "bot";
}

function runtimeTargetLabel(runtime: { name: string; slug: string }): string {
  const source = runtime.name.trim() || runtime.slug;
  return source
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

export interface DiscoverRuntimeTargetsOptions {
  cpUrl: string;
  project?: string;
  token: string;
}

/**
 * Discover runtime targets from the platform via `client.runtimes.list`.
 * Active, non-yanked runtimes become sidebar targets keyed by slug, so the
 * browser still only ever sends a target key that the platform itself vouched
 * for. Results are cached briefly to keep route handlers cheap.
 */
export async function discoverNodeRuntimeTargets(options: DiscoverRuntimeTargetsOptions): Promise<RuntimeTarget[]> {
  const key = JSON.stringify([options.cpUrl, options.project]);
  const cached = runtimeTargetsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const pending = (async () => {
    const client = new IntrospectionClient({
      token: options.token,
      advanced: { baseApiUrl: options.cpUrl },
    });
    try {
      const bySlug = new Map<string, RuntimeTarget>();
      for await (const runtime of client.runtimes.list({
        project: options.project,
        only_active: true,
        exclude_yanked: true,
        limit: 100,
      })) {
        if (bySlug.has(runtime.slug)) continue;
        bySlug.set(runtime.slug, {
          key: runtime.slug,
          label: runtimeTargetLabel(runtime),
          runtime: runtime.slug,
          description: runtime.description ?? undefined,
          icon: runtimeTargetIcon(runtime),
        });
      }
      return [...bySlug.values()].sort((a, b) => a.label.localeCompare(b.label));
    } finally {
      await client.shutdown();
    }
  })();
  runtimeTargetsCache.set(key, { expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS, value: pending });
  pending.catch(() => {
    if (runtimeTargetsCache.get(key)?.value === pending) runtimeTargetsCache.delete(key);
  });
  return pending;
}

async function resolveRuntimeId(config: NodeApiConfig, runtimeName: string, client: IntrospectionClient): Promise<string> {
  const key = JSON.stringify([config.cpUrl, config.project, runtimeName]);
  const cached = runtimeIdCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const pending = client.runtimes.resolve(runtimeName, config.project).then((runtime) => runtime.id);
  runtimeIdCache.set(key, { expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS, value: pending });
  pending.catch(() => {
    if (runtimeIdCache.get(key)?.value === pending) runtimeIdCache.delete(key);
  });
  return pending;
}

async function openRunner(config: NodeApiConfig, targetKey: string, userId: string): Promise<RunnerContext> {
  const target = config.targets.find((candidate) => candidate.key === targetKey);
  if (!target) throw new Error("Unknown runtime target");

  const client = new IntrospectionClient({
    token: config.token,
    advanced: { baseApiUrl: config.cpUrl },
  });
  try {
    const runtimeId = await resolveRuntimeId(config, target.runtime, client);
    const runner = await client.runtimes.runById(runtimeId, {
      identity: { user_id: userId },
      ttl_seconds: 900,
    });
    return {
      runner,
      close: async () => {
        await runner.close();
        await client.shutdown();
      },
    };
  } catch (error) {
    await client.shutdown();
    throw error;
  }
}

async function withRunner<T>(
  config: NodeApiConfig,
  targetKey: string,
  userId: string,
  operation: (runner: Runner) => Promise<T>,
): Promise<T> {
  const context = await openRunner(config, targetKey, userId);
  try {
    return await operation(context.runner);
  } finally {
    await context.close();
  }
}

export async function listNodeTasks(
  config: NodeApiConfig,
  targetKey: string,
  userId: string,
  limit = 50,
): Promise<Task[]> {
  return withRunner(config, targetKey, userId, async (runner) => {
    const tasks: Task[] = [];
    for await (const task of runner.tasks.list({ limit: 50 })) {
      if (!task.is_archived && workspaceKey(task) === targetKey) tasks.push(task);
      if (tasks.length >= limit) break;
    }
    return tasks.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  });
}

export async function loadNodeTask(
  config: NodeApiConfig,
  targetKey: string,
  taskId: string,
  userId: string,
) {
  return withRunner(config, targetKey, userId, async (runner) => {
    const task = await runner.tasks.get(taskId);
    if (workspaceKey(task) !== targetKey) throw new Error("Task does not belong to this workspace");
    const metadata = task.metadata && typeof task.metadata === "object" ? task.metadata : {};
    const conversationId = typeof metadata.conversation_id === "string" ? metadata.conversation_id : task.id;
    const items: ConversationItem[] = [];
    for await (const item of runner.conversations.items.list(conversationId, { order: "asc", limit: 100 })) {
      items.push(item);
    }
    return { task, messages: transcriptMessages(items) };
  });
}

export async function archiveNodeTask(
  config: NodeApiConfig,
  targetKey: string,
  taskId: string,
  userId: string,
): Promise<void> {
  await withRunner(config, targetKey, userId, async (runner) => {
    const task = await runner.tasks.get(taskId);
    if (workspaceKey(task) !== targetKey) throw new Error("Task does not belong to this workspace");
    await runner.tasks.archive(taskId);
  });
}

export async function cancelNodeRun(
  config: NodeApiConfig,
  targetKey: string,
  taskId: string,
  runId: string,
  userId: string,
): Promise<void> {
  await withRunner(config, targetKey, userId, async (runner) => {
    const task = await runner.tasks.get(taskId);
    if (workspaceKey(task) !== targetKey) throw new Error("Task does not belong to this workspace");
    await runner.tasks.runs.cancel(taskId, runId);
  });
}

export interface StartNodeRunInput {
  targetKey: string;
  taskId?: string;
  prompt?: string;
  title?: string;
  operationId?: string;
  clientMessageId?: string;
  resume?: ResumeEntry[];
}

export async function startNodeRunResponse(
  config: NodeApiConfig,
  input: StartNodeRunInput,
  userId: string,
): Promise<Response> {
  const context = await openRunner(config, input.targetKey, userId);
  try {
    let handle: RunHandle;
    if (!input.taskId) {
      if (!input.prompt?.trim()) throw new Error("A prompt is required for a new task");
      handle = await context.runner.tasks.start({
        prompt: input.prompt.trim(),
        title: (input.title ?? input.prompt).slice(0, 80),
        idle_timeout_seconds: 600,
        metadata: {
          starter_template: {
            workspace_key: input.targetKey,
            operation_id: input.operationId,
          },
        },
      });
    } else {
      const task = await context.runner.tasks.get(input.taskId);
      if (workspaceKey(task) !== input.targetKey) throw new Error("Task does not belong to this workspace");
      if (input.resume?.length) {
        handle = await context.runner.tasks.runs.resume(input.taskId, { resume: input.resume });
      } else {
        if (!input.prompt?.trim()) throw new Error("A prompt is required");
        handle = await context.runner.tasks.runs.create(input.taskId, {
          prompt: { text: input.prompt.trim() },
          kind: "prompt",
          metadata: { client_message_id: input.clientMessageId },
        });
      }
    }
    return streamResponse(handle, context.close);
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function attachNodeRunResponse(
  config: NodeApiConfig,
  targetKey: string,
  taskId: string,
  runId: string,
  userId: string,
): Promise<Response> {
  const context = await openRunner(config, targetKey, userId);
  try {
    const task = await context.runner.tasks.get(taskId);
    if (workspaceKey(task) !== targetKey) throw new Error("Task does not belong to this workspace");
    const run = await context.runner.tasks.runs.get(taskId, runId);
    return streamResponse(new RunHandle(null, run, context.runner.tasks.runs), context.close);
  } catch (error) {
    await context.close();
    throw error;
  }
}

function streamResponse(handle: RunHandle, close: () => Promise<void>): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  let closed = false;
  const closeOnce = async () => {
    if (closed) return;
    closed = true;
    await close();
  };
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (value: unknown) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
      };
      try {
        write({ kind: "meta", task: handle.task, run: handle.run });
        for await (const event of handle.stream({ signal: abort.signal })) write({ kind: "event", event });
      } catch (error) {
        if (!abort.signal.aborted) {
          write({ kind: "error", message: error instanceof Error ? error.message : String(error) });
        }
      } finally {
        await closeOnce();
        if (!abort.signal.aborted) controller.close();
      }
    },
    async cancel() {
      abort.abort();
      await closeOnce();
    },
  });
  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache, no-transform",
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
