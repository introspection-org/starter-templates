# Agent Workspace

A multi-runtime workspace starter built with Next.js, AG-UI, and the Introspection Node SDK.

It adds Supabase authentication, runtime-grouped chats, and concurrent background sessions to the Agent Chat foundation. Every platform request runs through a protected server route using one project API key; runtime selectors are allowlisted in server configuration.

## Run it

```bash
cp apps/agent-workspace/.env.example apps/agent-workspace/.env.local
pnpm install
pnpm dev:workspace -- --port 3203
```

Run these commands from the repository root. Set `INTROSPECTION_TOKEN` to a project API key and add your Supabase URL and publishable key. Configure multiple runtime workspaces with `INTROSPECTION_WORKSPACES_JSON`; see `.env.example`. Enable email/password auth and allow `http://localhost:3203/auth/callback` as a redirect URL. Supabase workspace tables, RLS, and Realtime are intentionally left for the next layer; Introspection remains the chat and run store.
