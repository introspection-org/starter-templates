import { expect, test, type Page } from "@playwright/test";

type MockTask = ReturnType<typeof task>;
type MockOptions = { listLimit?: number; startDelayMs?: number; taskLoadDelayMs?: number };

const pageErrors = new WeakMap<Page, Error[]>();
const serverErrors = new WeakMap<Page, string[]>();
const consoleErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, []);
  serverErrors.set(page, []);
  consoleErrors.set(page, []);
  page.on("pageerror", (error) => pageErrors.get(page)?.push(error));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.get(page)?.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 500) serverErrors.get(page)?.push(`${response.status()} ${response.url()}`);
  });
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) ?? []).toEqual([]);
  expect(serverErrors.get(page) ?? []).toEqual([]);
  expect(consoleErrors.get(page) ?? []).toEqual([]);
});

function task(id: string, title: string, workspaceKey: string, status = "completed") {
  const now = new Date().toISOString();
  return {
    id,
    org_id: "org-1",
    project_id: "project-1",
    created_at: now,
    updated_at: now,
    title,
    mode: "agent",
    status,
    runtime_id: "runtime-1",
    is_archived: false,
    metadata: {
      starter_template: { workspace_key: workspaceKey },
      active_run_id: status === "running" ? "run-1" : null,
      conversation_id: id,
    },
  };
}

function eventRecords(taskId: string, text: string) {
  return [
    { type: "RUN_STARTED", threadId: taskId, runId: "run-1" },
    { type: "TEXT_MESSAGE_START", messageId: `assistant-${taskId}`, role: "assistant" },
    { type: "TEXT_MESSAGE_CONTENT", messageId: `assistant-${taskId}`, delta: text },
    { type: "TEXT_MESSAGE_END", messageId: `assistant-${taskId}` },
    { type: "RUN_FINISHED", threadId: taskId, runId: "run-1", outcome: { type: "success" } },
  ];
}

async function mockIntrospection(page: Page, options: MockOptions = {}) {
  const tasks: MockTask[] = [];
  const messages = new Map<string, Array<{ id: string; role: "user" | "assistant"; content: string }>>();
  const requests: Array<{ targetKey: string; taskId?: string; prompt?: string; resume?: unknown[] }> = [];
  const cancels: Array<{ targetKey: string; taskId: string; runId: string }> = [];
  const taskLoads: string[] = [];
  const taskLists: string[] = [];
  await page.route("**/api/introspection/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/introspection/tasks" && request.method() === "GET") {
      const targetKey = url.searchParams.get("targetKey");
      taskLists.push(targetKey ?? "");
      const matches = tasks.filter((candidate) => !candidate.is_archived && candidate.metadata.starter_template.workspace_key === targetKey);
      return route.fulfill({ json: options.listLimit === undefined ? matches : matches.slice(0, options.listLimit) });
    }
    if (url.pathname === "/api/introspection/run" && request.method() === "POST") {
      if (options.startDelayMs) await new Promise((resolve) => setTimeout(resolve, options.startDelayMs));
      const body = request.postDataJSON() as { targetKey: string; title?: string; taskId?: string; prompt?: string; resume?: unknown[] };
      requests.push(body);
      const created = body.taskId
        ? tasks.find((candidate) => candidate.id === body.taskId)!
        : task(`task-${tasks.length + 1}`, body.title ?? "Untitled", body.targetKey, "running");
      if (!body.taskId) tasks.push(created);
      const run = { id: "run-1", task_id: created.id, status: "running" };
      const transcript = messages.get(created.id) ?? [];
      if (body.prompt) transcript.push({ id: `user-${transcript.length}`, role: "user", content: body.prompt });
      messages.set(created.id, transcript);

      let events;
      if (body.prompt === "Needs approval" || body.prompt === "Needs input" || body.prompt === "Needs two inputs") {
        created.status = "awaiting_user";
        const approval = body.prompt === "Needs approval";
        const interrupts = body.prompt === "Needs two inputs" ? [
          { id: "approval-1", reason: "approval", message: "Allow this action?", toolCallId: "tool-1" },
          { id: "input-1", reason: "missing information", message: "Which environment?", toolCallId: "tool-2" },
        ] : [{
          id: "approval-1",
          reason: approval ? "approval" : "missing information",
          message: approval ? "Allow this action?" : "Which environment?",
          toolCallId: "tool-1",
        }];
        events = [
          { type: "RUN_STARTED", threadId: created.id, runId: "run-1" },
          {
            type: "RUN_FINISHED",
            threadId: created.id,
            runId: "run-1",
            outcome: {
              type: "interrupt",
              interrupts,
            },
          },
        ];
      } else {
        const answer = body.resume?.length ? "Action approved." : `Reply to: ${body.prompt ?? "attached run"}`;
        transcript.push({ id: `assistant-${transcript.length}`, role: "assistant", content: answer });
        created.status = "completed";
        created.metadata.active_run_id = null;
        created.updated_at = new Date(Date.now() + 1).toISOString();
        events = eventRecords(created.id, answer);
      }
      return route.fulfill({
        contentType: "application/x-ndjson",
        body: [
          JSON.stringify({ kind: "meta", task: body.taskId ? null : created, run }),
          ...events.map((event) => JSON.stringify({ kind: "event", event })),
        ].join("\n") + "\n",
      });
    }
    if (url.pathname === "/api/introspection/run" && request.method() === "GET") {
      const taskId = url.searchParams.get("taskId")!;
      const found = tasks.find((candidate) => candidate.id === taskId)!;
      found.status = "completed";
      found.metadata.active_run_id = null;
      const answer = "Resumed after refresh.";
      messages.set(taskId, [...(messages.get(taskId) ?? []), { id: "assistant-resumed", role: "assistant", content: answer }]);
      return route.fulfill({
        contentType: "application/x-ndjson",
        body: [
          JSON.stringify({ kind: "meta", task: null, run: { id: "run-1", task_id: taskId, status: "running" } }),
          ...eventRecords(taskId, answer).map((event) => JSON.stringify({ kind: "event", event })),
        ].join("\n") + "\n",
      });
    }
    if (url.pathname === "/api/introspection/task" && request.method() === "GET") {
      if (options.taskLoadDelayMs) await new Promise((resolve) => setTimeout(resolve, options.taskLoadDelayMs));
      taskLoads.push(url.searchParams.get("taskId") ?? "");
      const found = tasks.find((candidate) => candidate.id === url.searchParams.get("taskId"));
      return found
        ? route.fulfill({ json: { task: found, messages: messages.get(found.id) ?? [] } })
        : route.fulfill({ status: 404, body: "not found" });
    }
    if (url.pathname === "/api/introspection/task" && request.method() === "DELETE") {
      const found = tasks.find((candidate) => candidate.id === url.searchParams.get("taskId"));
      if (found) found.is_archived = true;
      return route.fulfill({ status: 204, body: "" });
    }
    if (url.pathname === "/api/introspection/cancel" && request.method() === "POST") {
      cancels.push(request.postDataJSON() as { targetKey: string; taskId: string; runId: string });
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ status: 404, json: { message: `Unhandled ${request.method()} ${url.pathname}` } });
  });
  return { cancels, messages, requests, taskLists, taskLoads, tasks };
}

async function installStreamingRuns(page: Page) {
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.origin);
      if (url.pathname !== "/api/introspection/run" || init?.method !== "POST") return nativeFetch(input, init);
      const body = JSON.parse(String(init.body)) as { taskId?: string; prompt?: string };
      if (!body.taskId || !body.prompt?.startsWith("Long ")) return nativeFetch(input, init);
      const encoder = new TextEncoder();
      let timer = 0;
      const runId = `run-${body.taskId}`;
      const messageId = `stream-${body.taskId}`;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const write = (value: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
          write({ kind: "meta", task: null, run: { id: runId, task_id: body.taskId, status: "running" } });
          write({ kind: "event", event: { type: "RUN_STARTED", threadId: body.taskId, runId } });
          timer = window.setTimeout(() => {
            write({ kind: "event", event: { type: "TEXT_MESSAGE_START", messageId, role: "assistant" } });
            write({ kind: "event", event: { type: "TEXT_MESSAGE_CONTENT", messageId, delta: `Finished: ${body.prompt}` } });
            write({ kind: "event", event: { type: "TEXT_MESSAGE_END", messageId } });
            write({ kind: "event", event: { type: "RUN_FINISHED", threadId: body.taskId, runId, outcome: { type: "success" } } });
            controller.close();
          }, body.prompt === "Long A" ? 500 : 80);
        },
        cancel() {
          window.clearTimeout(timer);
        },
      });
      return new Response(stream, { headers: { "Content-Type": "application/x-ndjson" } });
    };
  });
}

async function openApp(page: Page, path = "/") {
  await page.goto(path);
  if (new URL(page.url()).pathname !== "/auth") return;
  await page.getByLabel("Email").fill("engineer@example.com");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.pathname !== "/auth");
}

test("requires Supabase authentication", async ({ page }) => {
  const apiResponse = await page.request.get("/api/introspection/tasks?targetKey=agent", { maxRedirects: 0 });
  expect(apiResponse.status()).toBe(401);
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("signs out and returns to authentication", async ({ page }) => {
  await mockIntrospection(page);
  await openApp(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/auth/);
});

test("creates a Supabase account", async ({ page }) => {
  await mockIntrospection(page);
  await page.goto("/auth");
  await page.getByRole("button", { name: "Need an account? Sign up" }).click();
  await page.getByLabel("Email").fill("engineer@example.com");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("rejects external post-auth redirects", async ({ page }) => {
  await mockIntrospection(page);
  await page.goto("/auth?next=%2F%5Cevil.example");
  const expectedOrigin = new URL(page.url()).origin;
  await page.getByLabel("Email").fill("engineer@example.com");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL((url) => url.origin === expectedOrigin && url.pathname === "/");
});

test("renders the correct template navigation", async ({ page }, testInfo) => {
  await mockIntrospection(page);
  await openApp(page);
  if (testInfo.project.name === "agent-workspace") {
    await expect(page.getByText("Workspaces", { exact: true })).toBeVisible();
    await expect(page.getByText("Coding Agent", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Research Agent", { exact: true }).first()).toBeVisible();
  } else {
    await expect(page.getByText("Chats", { exact: true })).toBeVisible();
    await expect(page.getByText("Workspaces", { exact: true })).toHaveCount(0);
  }
});

test("supports mobile sidebar keyboard and touch navigation", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await mockIntrospection(page);
  await openApp(page);
  const open = page.getByLabel("Open sidebar");
  const box = await open.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await open.click();
  await expect(page.locator(".sidebar")).toHaveClass(/sidebar-open/);
  await page.keyboard.press("Escape");
  await expect(page.locator(".sidebar")).not.toHaveClass(/sidebar-open/);
});

test("creates and switches between independent chats", async ({ page }) => {
  await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("First chat");
  await page.getByLabel("Send").click();
  await expect(page.locator(".assistant-message")).toContainText("Reply to: First chat");

  await page.locator(".new-chat, .workspace-add").first().click();
  await expect(page.locator(".messages")).toHaveAttribute("data-empty", "true");
  await page.getByLabel("Message").fill("Second chat");
  await page.getByLabel("Send").click();
  await expect(page.locator(".assistant-message")).toContainText("Reply to: Second chat");

  await page.locator(".task-row").filter({ hasText: "First chat" }).click();
  await expect(page.locator(".user-message")).toHaveText("First chat");
  await expect(page.locator(".assistant-message")).toContainText("Reply to: First chat");
});

test("keeps overlapping runs isolated while switching chats", async ({ page }, testInfo) => {
  await installStreamingRuns(page);
  const state = await mockIntrospection(page);
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const first = task("task-a", "Chat A", targetKey);
  const second = task("task-b", "Chat B", targetKey);
  state.tasks.push(first, second);
  state.messages.set(first.id, [{ id: "a-user", role: "user", content: "Initial A" }]);
  state.messages.set(second.id, [{ id: "b-user", role: "user", content: "Initial B" }]);
  await openApp(page, `/?chat=${first.id}${testInfo.project.name === "agent-workspace" ? "&workspace=coding" : ""}`);

  await page.getByLabel("Message").fill("Long A");
  await page.getByLabel("Send").click();
  await expect(page.getByLabel("Stop")).toBeVisible();
  await page.locator(".task-row").filter({ hasText: "Chat B" }).click();
  await page.getByLabel("Message").fill("Long B");
  await page.getByLabel("Send").click();
  await expect(page.locator(".assistant-message")).toContainText("Finished: Long B");
  await expect(page.locator(".task-row").filter({ hasText: "Chat A" }).locator(".status-unread")).toBeVisible();

  await page.locator(".task-row").filter({ hasText: "Chat A" }).click();
  await expect(page.locator(".assistant-message")).toContainText("Finished: Long A");
  await expect(page.locator(".assistant-message")).not.toContainText("Finished: Long B");
});

test("stops the exact active run and restores the composer", async ({ page }, testInfo) => {
  await installStreamingRuns(page);
  const state = await mockIntrospection(page);
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const active = task("task-cancel", "Cancel chat", targetKey);
  state.tasks.push(active);
  state.messages.set(active.id, [{ id: "cancel-user", role: "user", content: "Initial" }]);
  await openApp(page, `/?chat=${active.id}${testInfo.project.name === "agent-workspace" ? "&workspace=coding" : ""}`);

  await page.getByLabel("Message").fill("Long A");
  await page.getByLabel("Send").click();
  await page.getByLabel("Stop").click();
  await expect(page.getByLabel("Send")).toBeVisible();
  expect(state.cancels).toEqual([{ targetKey, taskId: active.id, runId: `run-${active.id}` }]);
});

test("hydrates a completed chat after refresh", async ({ page }) => {
  await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Keep this chat");
  await page.getByLabel("Send").click();
  await expect(page.locator(".assistant-message")).toContainText("Reply to: Keep this chat");
  await page.reload();
  await expect(page.locator(".user-message")).toHaveText("Keep this chat");
  await expect(page.locator(".assistant-message")).toContainText("Reply to: Keep this chat");
});

test("reuses cached task state while switching within the stale window", async ({ page }, testInfo) => {
  const state = await mockIntrospection(page);
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const first = task("task-cache-a", "Cached A", targetKey);
  const second = task("task-cache-b", "Cached B", targetKey);
  state.tasks.push(first, second);
  state.messages.set(first.id, [{ id: "cache-a", role: "user", content: "A" }]);
  state.messages.set(second.id, [{ id: "cache-b", role: "user", content: "B" }]);
  await openApp(page, `/?chat=${first.id}${testInfo.project.name === "agent-workspace" ? "&workspace=coding" : ""}`);
  await expect(page.locator(".user-message")).toHaveText("A");
  await page.locator(".task-row").filter({ hasText: "Cached B" }).click();
  await expect(page.locator(".user-message")).toHaveText("B");
  await page.locator(".task-row").filter({ hasText: "Cached A" }).click();
  await expect(page.locator(".user-message")).toHaveText("A");

  expect(state.taskLoads.filter((id) => id === first.id)).toHaveLength(1);
  expect(state.taskLoads.filter((id) => id === second.id)).toHaveLength(1);
  expect(state.taskLists.filter((key) => key === targetKey)).toHaveLength(1);
});

test("loads a deep-linked chat outside the cached task window before enabling send", async ({ page }, testInfo) => {
  const state = await mockIntrospection(page, { listLimit: 0, taskLoadDelayMs: 300 });
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const older = task("task-older", "Older chat", targetKey);
  state.tasks.push(older);
  state.messages.set(older.id, [{ id: "user-older", role: "user", content: "Older question" }]);

  await openApp(page, `/?chat=${older.id}${testInfo.project.name === "agent-workspace" ? "&workspace=coding" : ""}`);
  await expect(page.getByLabel("Message")).toBeDisabled();
  await expect(page.getByText("Loading conversation…")).toBeVisible();
  await expect(page.locator(".user-message")).toHaveText("Older question");
  await expect(page.getByLabel("Message")).toBeEnabled();
});

test("keeps an optimistic new task selected until metadata arrives", async ({ page }) => {
  await mockIntrospection(page, { startDelayMs: 300 });
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Slow start");
  await page.getByLabel("Send").click();

  await expect(page.locator(".user-message")).toHaveText("Slow start");
  await expect(page.locator(".new-chat, .workspace-add").first()).toBeDisabled();
  await expect(page.locator(".assistant-message")).toContainText("Reply to: Slow start");
  await expect(page.locator(".new-chat, .workspace-add").first()).toBeEnabled();
});

test("resumes an active run after refresh", async ({ page }, testInfo) => {
  const state = await mockIntrospection(page);
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const active = task("task-active", "Active chat", targetKey, "running");
  state.tasks.push(active);
  state.messages.set(active.id, [{ id: "user-active", role: "user", content: "Keep going" }]);
  await openApp(page, "/?chat=task-active");
  await expect(page.locator(".assistant-message")).toContainText("Resumed after refresh.");
});

test("renders an approval interrupt and resumes it", async ({ page }) => {
  const state = await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Needs approval");
  await page.getByLabel("Send").click();
  await expect(page.getByText("Approval required")).toBeVisible();
  await expect(page.getByText("Allow this action?")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".assistant-message")).toContainText("Action approved.");
  expect(state.requests.at(-1)?.resume).toHaveLength(1);
});

test("restores an approval interrupt after refresh", async ({ page }, testInfo) => {
  const state = await mockIntrospection(page);
  const targetKey = testInfo.project.name === "agent-workspace" ? "coding" : "agent";
  const waiting = task("task-waiting", "Waiting chat", targetKey, "awaiting_user");
  waiting.metadata.active_run_id = null;
  Object.assign(waiting.metadata, {
    pending_interrupts: [{ id: "approval-1", reason: "approval", message: "Approve after refresh?", toolCallId: "tool-1" }],
  });
  state.tasks.push(waiting);
  state.messages.set(waiting.id, [{ id: "user-waiting", role: "user", content: "Do the action" }]);
  await openApp(page, "/?chat=task-waiting");
  await expect(page.getByText("Approve after refresh?")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.locator(".assistant-message")).toContainText("Action approved.");
});

test("collects free-text human input and resumes", async ({ page }) => {
  const state = await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Needs input");
  await page.getByLabel("Send").click();
  await expect(page.getByText("Which environment?")).toBeVisible();
  await page.getByLabel("Response").fill("Staging");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".assistant-message")).toContainText("Action approved.");
  expect(state.requests.at(-1)?.resume).toHaveLength(1);
});

test("collects every interrupt before resuming", async ({ page }) => {
  const state = await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Needs two inputs");
  await page.getByLabel("Send").click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Response ready")).toBeVisible();
  await page.getByLabel("Response").fill("Staging");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".assistant-message")).toContainText("Action approved.");
  expect(state.requests.at(-1)?.resume).toHaveLength(2);
});

test("does not carry an unsent draft between chats", async ({ page }) => {
  await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Saved chat");
  await page.getByLabel("Send").click();
  await expect(page.locator(".assistant-message")).toContainText("Reply to: Saved chat");
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("unsent text");
  await page.locator(".task-row").filter({ hasText: "Saved chat" }).click();
  await expect(page.getByLabel("Message")).toHaveValue("");
});

test("archives an idle chat and removes it from history", async ({ page }) => {
  await mockIntrospection(page);
  await openApp(page);
  await page.locator(".new-chat, .workspace-add").first().click();
  await page.getByLabel("Message").fill("Archive me");
  await page.getByLabel("Send").click();
  await expect(page.locator(".task-row").filter({ hasText: "Archive me" })).toBeVisible();
  await page.getByLabel("Archive chat").click();
  await expect(page.locator(".task-row").filter({ hasText: "Archive me" })).toHaveCount(0);
});

test("keeps workspace tasks isolated by runtime target", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "agent-workspace", "Workspace-only behavior");
  const state = await mockIntrospection(page);
  await openApp(page);
  await page.getByLabel("New chat in Research Agent").click();
  await page.getByLabel("Message").fill("Research this");
  await page.getByLabel("Send").click();
  await expect(page.locator(".context-chip")).toContainText("Research Agent");
  expect(state.requests.at(-1)?.targetKey).toBe("research");

  await page.getByLabel("New chat in Coding Agent").click();
  await page.getByLabel("Message").fill("Code this");
  await page.getByLabel("Send").click();
  await expect(page.locator(".context-chip")).toContainText("Coding Agent");
  expect(state.requests.at(-1)?.targetKey).toBe("coding");
});
