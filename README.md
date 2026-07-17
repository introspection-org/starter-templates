# Introspection starter templates

Two hackathon-ready Next.js references for building task-backed agent applications with the latest Introspection Node SDK and AG-UI.

| Template | Best for | Included |
| --- | --- | --- |
| [`agent-chat`](apps/agent-chat) | One configured runtime | Concurrent chats, streaming, task history, refresh/resume, HITL, cancel, archive |
| [`agent-workspace`](apps/agent-workspace) | Several configured runtimes | Everything in Agent Chat plus runtime-grouped workspaces and concurrent runtime sessions |

## Authentication model

Both templates use Supabase Auth for application users and a project API key used only by server-side Introspection code.

```text
Authenticated browser (Supabase user ID)
  -> protected same-origin Next.js route
  -> Introspection Node SDK + server-only API key
  -> Control Plane / Data Plane
  -> streamed AG-UI events through the same route
```

The browser receives the Supabase publishable key, which is designed for public clients, but never receives an Introspection token, Data Plane URL, or Data Plane cookie. Every runner uses the authenticated Supabase `user.id` as its Introspection identity, so task history is user-scoped.

The API currently treats operation and message IDs as metadata rather than enforced idempotency keys. Applications that automatically retry ambiguous task-creation failures should reconcile those IDs before retrying.

> **Before a public deployment:** add per-user rate limiting to the protected agent routes. Authentication prevents anonymous API-key use but does not by itself control how much an authenticated user can spend.

## Quick start

```bash
pnpm install
cp apps/agent-chat/.env.example apps/agent-chat/.env.local
pnpm dev:chat
```

Required configuration:

```dotenv
INTROSPECTION_CP_URL=https://api.staging.introspection.dev
INTROSPECTION_TOKEN=intro_...
INTROSPECTION_RUNTIME=coding-agent
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

`INTROSPECTION_PROJECT` is optional when the API key already selects the project. In Supabase, enable email/password authentication and add `http://localhost:3202/auth/callback` or `http://localhost:3203/auth/callback` to the permitted redirect URLs. Use `https://api.introspection.dev` when targeting production.

## Architecture

- The Introspection task is the chat record. No second chat database is required.
- Task lists and transcripts are loaded through protected server routes and remain scoped to the authenticated Supabase user ID.
- Zustand keeps independent live session state for concurrent chats.
- React Query owns task-list fetching and invalidation.
- `AbstractAgent` reduces streamed AG-UI events into messages, tools, and interrupts.
- Streamdown renders incremental Markdown.

The route handlers and SDK streams use a five-minute execution limit. The sidebar intentionally shows the 50 most recent chats per workspace; adapt pagination and deployment limits for longer-running production workloads.

## Validate

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```
