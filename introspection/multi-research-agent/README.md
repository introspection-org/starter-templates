# Multi-Research Agent

Multi-agent research recipe. The coordinator decomposes a question into independent angles, fans out parallel `researcher` subagents (each fetches and cites public sources via bash), then hands all findings to a `writer` subagent that composes a cited brief. Demonstrates pi recipe subagents and background delegation through the `agent` tool.

Deploy with the manifest at `.introspection/multi-research-agent.yaml` (repo root). No MCP bindings required.
