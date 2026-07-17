# Agent Chat

A focused single-runtime chat starter built with Next.js, AG-UI, and the Introspection Node SDK.

It includes concurrent task-backed chats, optimistic messages, streamed responses, refresh/resume, generic human-in-the-loop interrupts, cancellation, and archive. The API key stays on the server; the browser calls only the app's same-origin route handlers.

## Run it

```bash
cp apps/agent-chat/.env.example apps/agent-chat/.env.local
pnpm install
pnpm dev:chat -- --port 3202
```

Run these commands from the repository root. Set `INTROSPECTION_TOKEN` to a project API key and configure `INTROSPECTION_RUNTIME`. The included anonymous cookie is identity only: before public deployment, add authentication and rate limiting and replace `templateUserId()` with your application's authenticated user ID.
