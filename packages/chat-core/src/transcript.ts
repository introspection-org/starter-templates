import type { Message } from "@ag-ui/core";
import type { ConversationItem, InputMessage, OutputMessage, Task } from "@introspection-sdk/types";

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function textFromParts(value: unknown): string {
  const parts = Array.isArray(record(value).parts) ? record(value).parts as unknown[] : [];
  return parts
    .map(record)
    .filter((part) => part.type === "text" && typeof part.content === "string")
    .map((part) => part.content as string)
    .join("\n");
}

function messagesFromInput(input: InputMessage, prefix: string): Message[] {
  const source = record(input);
  const role = source.role;
  const content = textFromParts(input);
  if ((role === "user" || role === "system" || role === "developer") && content) {
    return [{ id: `${prefix}:${role}`, role, content } as Message];
  }

  if (role !== "tool") return [];
  const result: Message[] = [];
  const parts = Array.isArray(source.parts) ? source.parts.map(record) : [];
  for (const [index, part] of parts.entries()) {
    if (part.type !== "tool_call_response" || typeof part.id !== "string") continue;
    result.push({
      id: `${prefix}:tool:${index}`,
      role: "tool",
      toolCallId: part.id,
      content: JSON.stringify(part.response ?? part.result ?? null),
    });
  }
  return result;
}

function messagesFromOutput(output: OutputMessage | null | undefined, prefix: string): Message[] {
  if (!output) return [];
  const source = record(output);
  const parts = Array.isArray(source.parts) ? source.parts.map(record) : [];
  const result: Message[] = [];
  let text = "";
  const toolCalls: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> = [];
  for (const part of parts) {
    if (part.type === "text" && typeof part.content === "string") text += part.content;
    if (part.type === "tool_call" && typeof part.id === "string") {
      toolCalls.push({
        id: part.id,
        type: "function",
        function: {
          name: typeof part.name === "string" ? part.name : "tool",
          arguments: JSON.stringify(part.arguments ?? {}),
        },
      });
    }
  }
  if (text || toolCalls.length) {
    result.push({
      id: `${prefix}:assistant`,
      role: "assistant",
      ...(text ? { content: text } : {}),
      ...(toolCalls.length ? { toolCalls } : {}),
    } as Message);
  }
  return result;
}

export function transcriptMessages(items: ConversationItem[]): Message[] {
  const result: Message[] = [];
  let previousInputs: string[] = [];
  const ordered = [...items].sort((left, right) => {
    const leftTime = Date.parse(left.created_at);
    const rightTime = Date.parse(right.created_at);
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
    return left.id.localeCompare(right.id);
  });
  for (const item of ordered) {
    const inputs = item.input_messages.map((input) => JSON.stringify(input));
    let newInputIndex = 0;
    while (newInputIndex < previousInputs.length && inputs[newInputIndex] === previousInputs[newInputIndex]) {
      newInputIndex += 1;
    }
    if (newInputIndex !== previousInputs.length) newInputIndex = 0;
    for (const [index, input] of item.input_messages.entries()) {
      if (index < newInputIndex) continue;
      result.push(...messagesFromInput(input, `${item.id}:input:${index}`));
    }
    result.push(...messagesFromOutput(item.output_message, item.response_id ?? item.id));
    previousInputs = inputs;
  }
  return result;
}

export function workspaceKey(task: Task): string | null {
  const template = record(record(task.metadata).starter_template);
  return typeof template.workspace_key === "string" ? template.workspace_key : null;
}
