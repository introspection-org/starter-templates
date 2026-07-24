# Agent Chat

A focused single-runtime starter with the complete chat lifecycle: Supabase authentication, concurrent task-backed chats, optimistic messages, streaming, refresh/resume, generic human-in-the-loop interrupts, cancellation, and archive.

[![Agent Chat running several real conversations](../../docs/images/agent-chat.png)](../../docs/images/agent-chat.png)

Use this template when every chat should use the same Introspection runtime. The browser calls only same-origin Next.js routes; the Introspection API key and Node SDK remain on the server.

## Run it

From the repository root:

```bash
cp apps/agent-chat/.env.example apps/agent-chat/.env.local
pnpm install
pnpm dev:chat -- --port 3202
```

Set `INTROSPECTION_TOKEN` to a project API key, set `INTROSPECTION_RUNTIME` to one stable Runtime slug or group ID, and add your Supabase URL and publishable key. Enable email/password auth and allow `http://localhost:3202/auth/callback` as a redirect URL.

## Folder structure

```text
src/
  app/
    api/introspection/
      tasks/route.ts       # List the authenticated user's chats
      task/route.ts        # Load or archive one chat
      run/route.ts         # Start, continue, or attach to a run stream
      cancel/route.ts      # Cancel an active run
    auth/                  # Sign-in form and Supabase callback
    page.tsx               # Authenticated app entry point
  lib/
    runtime-targets.ts     # Single server-side runtime allowlist entry
    template-user.ts       # Validated Supabase claim -> identity user ID
    supabase/              # Browser/server Supabase clients
    user-menu.tsx          # Account and sign-out UI
  proxy.ts                 # Refreshes auth and protects routes
```

Reusable chat behavior lives in [`packages/chat-core`](../../packages/chat-core). The local API files should stay thin so authentication and server configuration remain visible when this app is copied out of the monorepo.

## Lifecycle

1. `page.tsx` validates the Supabase user and renders `ChatApp` with one runtime target.
2. A first prompt creates an Introspection task through the server-only Node SDK.
3. The NDJSON response carries task/run metadata followed by AG-UI events.
4. A per-chat Zustand session reduces those events and stays alive when another chat is selected.
5. React Query refreshes the task sidebar; transcripts and active runs hydrate on reload.

Supabase is used only for authentication. Chats remain stored as user-scoped Introspection tasks, so this template needs no chat schema or Realtime subscription.

## Customize it

- Set `INTROSPECTION_AGENT_LABEL` to rename the sidebar runtime.
- Set `INTROSPECTION_RUNTIME` to the stable Runtime slug or group ID this single-agent app runs.
- Edit shared UI and tool/HITL rendering in `packages/chat-core/src/chat-app.tsx` and `styles.css`.
- Add product tables to Supabase only when your application needs domain data beyond chats.

See the [root architecture guide](../../README.md) for state ownership, stream transport, production notes, and validation commands.
