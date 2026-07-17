# Introspection starter templates

Two hackathon-ready Next.js references for building task-backed agent applications with the latest Introspection Node SDK and AG-UI.

| Template | Best for | Included |
| --- | --- | --- |
| [`agent-chat`](apps/agent-chat) | One configured runtime | Concurrent chats, streaming, task history, refresh/resume, HITL, cancel, archive |
| [`agent-workspace`](apps/agent-workspace) | Several configured runtimes | Everything in Agent Chat plus runtime-grouped workspaces and concurrent runtime sessions |

## Authentication model

Both templates intentionally demonstrate one path: a project API key used only by server-side Node code.

```text
Browser UI
  -> same-origin Next.js route
  -> Introspection Node SDK + server-only API key
  -> Control Plane / Data Plane
  -> streamed AG-UI events through the same route
```

The browser never receives an Introspection token, Data Plane URL, or Data Plane cookie. This makes the templates work with shared Data Planes without adding customer origins to a shared CORS allowlist.

The API currently treats operation and message IDs as metadata rather than enforced idempotency keys. Applications that automatically retry ambiguous task-creation failures should reconcile those IDs before retrying.

> **Before a public deployment:** the included signed anonymous cookie provides stable per-browser identity, not authentication or abuse protection. Anyone who can reach the app can spend the server-side API key. Add your product authentication and rate limits, then return the authenticated user ID from `templateUserId()`.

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
AUTH_SECRET=replace-with-at-least-32-random-characters
```

Generate the cookie secret with `openssl rand -base64 32`. Use `https://api.introspection.dev` instead when targeting production.

`INTROSPECTION_PROJECT` is optional when the API key already selects the project. The example identity cookie makes the demo multi-user; replace `templateUserId()` with the stable user ID from your own authentication system.

## Architecture

- The Introspection task is the chat record. No second chat database is required.
- Task lists and transcripts are loaded through server routes and remain scoped to the signed runner identity.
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
