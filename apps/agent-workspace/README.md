# Agent Workspace

A multi-runtime workspace starter built with Next.js, AG-UI, and the Introspection Node SDK.

It adds runtime-grouped chats and concurrent background sessions to the Agent Chat foundation. Every platform request runs through a server route using one project API key; runtime selectors are allowlisted in server configuration.

## Run it

```bash
cp apps/agent-workspace/.env.example apps/agent-workspace/.env.local
pnpm install
pnpm dev:workspace -- --port 3203
```

Run these commands from the repository root. Set `INTROSPECTION_TOKEN` to a project API key. Configure multiple workspaces with `INTROSPECTION_WORKSPACES_JSON`; see `.env.example`. The included anonymous cookie is identity only: before public deployment, add authentication and rate limiting and replace `templateUserId()` with your application's authenticated user ID.
