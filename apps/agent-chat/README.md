# Agent Chat

A focused single-runtime chat starter built with Next.js, AG-UI, and the Introspection Node SDK.

It includes Supabase authentication, concurrent task-backed chats, optimistic messages, streamed responses, refresh/resume, generic human-in-the-loop interrupts, cancellation, and archive. The Introspection API key stays on the server; the browser calls only the app's same-origin route handlers.

## Run it

```bash
cp apps/agent-chat/.env.example apps/agent-chat/.env.local
pnpm install
pnpm dev:chat -- --port 3202
```

Run these commands from the repository root. Set `INTROSPECTION_TOKEN` to a project API key, configure `INTROSPECTION_RUNTIME`, and add your Supabase URL and publishable key. Enable email/password auth and allow `http://localhost:3202/auth/callback` as a redirect URL. Chats remain stored as Introspection tasks; Supabase is used only for authentication in this template.
