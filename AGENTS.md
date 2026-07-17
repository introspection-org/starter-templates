# Introspection starter templates

- Both applications consume the shared `@introspection-template/chat-core` package.
- Keep all platform transport in the latest Introspection Node SDK. Browser code calls only same-origin template routes and never receives platform credentials.
- Application users authenticate with Supabase. Introspection access intentionally uses only a server-side project API key; do not add service-account, federated, browser-token, or Data Plane cookie flows.
- `agent-workspace` may extend `agent-chat`; shared code must never import either app.
- Never commit API keys or other platform credentials.
- Validate changes with `pnpm lint`, `pnpm typecheck`, `pnpm test`, and both production builds.
