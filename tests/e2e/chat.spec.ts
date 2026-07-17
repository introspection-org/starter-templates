import { expect, test, type Page } from "@playwright/test";

type MockTask = ReturnType<typeof task>;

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

async function mockIntrospection(page: Page) {
  const tasks: MockTask[] = [];
  const messages = new Map<string, Array<{ id: string; role: "user" | "assistant"; content: string }>>();
  const requests: Array<{ targetKey: string; taskId?: string; prompt?: string; resume?: unknown[] }> = [];
  await page.route("**/api/introspection/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/introspection/tasks" && request.method() === "GET") {
      const targetKey = url.searchParams.get("targetKey");
      return route.fulfill({
        json: tasks.filter((candidate) => !candidate.is_archived && candidate.metadata.starter_template.workspace_key === targetKey),
      });
    }
    if (url.pathname === "/api/introspection/run" && request.method() === "POST") {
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
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ status: 404, json: { message: `Unhandled ${request.method()} ${url.pathname}` } });
  });
  return { messages, requests, tasks };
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
