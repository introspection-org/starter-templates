// Human-in-the-loop send gate on the pi `tool_call` event. Every tool call
// flows through resolveToolPolicy() (pure, synchronous); only gated Gmail
// sends touch askUserApproval(), which resolves the best available channel
// on any pi host: auto-approve in headless/CI runs (PI_ASK_USER_AUTO_APPROVE),
// local TUI/RPC dialogs when the host has UI, an interrupt-resume pause on
// hosted runtimes (PI_INTERRUPT_RESUME), or an explicit "interaction
// unavailable" fallback. Block reasons reuse the frozen pi-recipes envelopes
// (Revision requested. Feedback: ... / decline) so the model knows whether to
// revise or stop.

import type {
  ExtensionAPI,
  ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import { askUserApproval } from "@introspection-ai/pi-recipes/interactions";

const SEND_TOOLS = new Set([
  "GMAIL_SEND_EMAIL",
  "GMAIL_REPLY_TO_THREAD",
  "GMAIL_SEND_DRAFT",
]);

// Sends can also travel through the bash MCP CLI (`mcp call gmail.<TOOL> ...`)
// when the host exposes MCP that way; the gate must catch that path too.
const BASH_SEND_RE =
  /\bmcp\s+call\s+gmail\.(GMAIL_SEND_EMAIL|GMAIL_REPLY_TO_THREAD|GMAIL_SEND_DRAFT)\b/;

type PolicyDecision = "allow" | "deny" | "ask";

function resolveToolPolicy(event: ToolCallEvent): PolicyDecision {
  if (SEND_TOOLS.has(event.toolName)) return "ask";
  if (event.toolName === "bash") {
    const command = String(
      (event.input as Record<string, unknown>).command ?? "",
    );
    if (BASH_SEND_RE.test(command)) return "ask";
  }
  return "allow";
}

function pickString(
  input: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return undefined;
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    const decision = resolveToolPolicy(event);
    if (decision === "allow") return;
    if (decision === "deny")
      return { block: true, reason: "Blocked by recipe policy." };

    const input = event.input as Record<string, unknown>;
    const isBash = event.toolName === "bash";
    const to = pickString(input, ["recipient_email", "to", "recipientEmail"]);
    const subject = pickString(input, ["subject"]);
    const body = pickString(input, ["body", "message_body", "messageBody"]);
    const threadId = pickString(input, ["thread_id", "threadId"]);
    const draftId = pickString(input, ["draft_id", "draftId"]);
    const command = isBash ? String(input.command ?? "") : undefined;

    const result = await askUserApproval(
      {
        kind: "email_send",
        message:
          to && subject
            ? `Approve sending email to ${to}: ${subject}?`
            : `Approve Gmail send (${isBash ? "via MCP CLI" : event.toolName})?`,
        title: subject ?? "Gmail send",
        body: body ?? command ?? JSON.stringify(input, null, 2),
        sections: [
          {
            title: "Details",
            items: [
              `Tool: ${isBash ? "bash → mcp call gmail" : event.toolName}`,
              ...(to ? [`To: ${to}`] : []),
              ...(threadId ? [`Thread: ${threadId}`] : []),
              ...(draftId ? [`Draft: ${draftId}`] : []),
            ],
          },
        ],
        metadata: { toolName: event.toolName, input },
      },
      { toolCallId: event.toolCallId, ctx, signal: ctx.signal },
    );

    if (result.outcome.type === "approved") return;
    const reason =
      result.content
        .map((c) => c.text)
        .join("\n")
        .trim() || "Send not approved.";
    return { block: true, reason };
  });
}
