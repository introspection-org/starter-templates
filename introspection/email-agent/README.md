# Email Agent

Gmail assistant recipe. Searches email, drafts replies in the user's voice, and gates every send (GMAIL_SEND_EMAIL, GMAIL_REPLY_TO_THREAD, GMAIL_SEND_DRAFT, including sends issued through the bash MCP CLI as `mcp call gmail.<TOOL> ...`) behind human approval via a `tool_call` hook. On hosted runtimes the approval surfaces as an AG-UI interrupt with reason `confirmation`, which the starter templates render as an approval panel in place of the composer. A read-only `explorer` subagent handles quick searches.

Deploy with the manifest at `.introspection/email-agent.yaml` (repo root). Requires a `gmail` MCP binding.
