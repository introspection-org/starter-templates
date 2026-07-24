# Agent Workspace

A multi-runtime starter that groups concurrent chats into named workspaces. It includes the full Agent Chat lifecycle plus a server-side runtime allowlist and workspace-scoped task metadata.

[![Agent Workspace with concurrent runtime groups](../../docs/images/agent-workspace.png)](../../docs/images/agent-workspace.png)

Use this template when users should move among several purpose-built agent runtimes while keeping each workspace's chats together. Every platform request runs through a protected server route using one project API key.

## Run it

From the repository root:

```bash
cp apps/agent-workspace/.env.example apps/agent-workspace/.env.local
pnpm install
pnpm dev:workspace -- --port 3203
```

Set the Introspection project API key and Supabase public configuration, then enable email/password auth and allow `http://localhost:3203/auth/callback` as a redirect URL.

Configure workspace targets with server-only JSON:

```dotenv
INTROSPECTION_WORKSPACES_JSON=[{"key":"coding","label":"Coding Agent","runtime":"coding-agent","icon":"code"},{"key":"research","label":"Research Agent","runtime":"research-agent","icon":"search"}]
```

Each `key` must be stable and unique. `runtime` is a stable Runtime slug or group ID routed atomically when the Node SDK runs it, while `label` and `icon` are presentation metadata sent to the browser. If JSON is omitted, the app discovers every Runtime selected by the project API key.

## Folder structure

```text
src/
  app/
    api/introspection/     # Protected list/load/archive/run/cancel adapters
    auth/                  # Supabase sign-in and callback
    page.tsx               # Authenticated workspace entry point
  lib/
    runtime-targets.ts     # Parses and validates the workspace allowlist
    template-user.ts       # Validated Supabase claim -> identity user ID
    supabase/              # Browser/server Supabase clients
    user-menu.tsx          # Account and sign-out UI
  proxy.ts                 # Refreshes auth and protects routes
```

The workspace app shares all session, streaming, transcript, and UI behavior from [`packages/chat-core`](../../packages/chat-core). Only target configuration and app wiring differ from Agent Chat.

## Workspace lifecycle

1. The server parses the configured target allowlist and passes safe labels/keys to `ChatApp`.
2. Selecting a workspace scopes list and create operations to its target key.
3. New tasks receive `metadata.starter_template.workspace_key` on the server.
4. Reads, runs, cancellation, and archive verify that metadata before acting.
5. The session registry keeps chats in different workspaces streaming concurrently.

The target key provides organization, not a security sandbox between runtimes. User identity still scopes all task access, and runtime selection remains server allowlisted.

Supabase workspace tables, RLS, and Realtime are intentionally not required: Introspection remains the chat and run store. Add Supabase domain tables if your product later needs teams, projects, membership, or other collaborative data.

## Customize it

- Add, remove, or reorder entries in `INTROSPECTION_WORKSPACES_JSON`.
- Extend the `RuntimeTarget` presentation fields for custom icons or descriptions.
- Customize shared messages, tools, HITL, and layout in `packages/chat-core`.
- Keep arbitrary Runtime selectors out of client requests; expose only configured target keys.

See the [root architecture guide](../../README.md) for state ownership, stream transport, production notes, and validation commands.
