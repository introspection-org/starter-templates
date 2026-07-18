import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  retries: 1,
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "agent-chat", use: { baseURL: "http://127.0.0.1:3202" } },
    { name: "agent-workspace", use: { baseURL: "http://127.0.0.1:3203" } },
  ],
  webServer: [
    { command: "pnpm test:auth-server", port: 3210, reuseExistingServer: true },
    { command: "pnpm dev:chat", port: 3202, reuseExistingServer: true, env: { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3210", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", INTROSPECTION_RUNTIME: "coding-agent" } },
    {
      command: "pnpm dev:workspace",
      port: 3203,
      reuseExistingServer: true,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3210",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
        INTROSPECTION_WORKSPACES_JSON: JSON.stringify([
          { key: "coding", label: "Coding Agent", runtime: "coding-agent", icon: "code" },
          { key: "research", label: "Research Agent", runtime: "research-agent", icon: "search" },
        ]),
      },
    },
  ],
});
