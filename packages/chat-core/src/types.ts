import type { Interrupt, Message } from "@ag-ui/core";

export interface RuntimeTarget {
  key: string;
  label: string;
  runtime: string;
  description?: string;
  icon?: "bot" | "code" | "mail" | "search" | "sparkles";
}

export type PublicRuntimeTarget = Omit<RuntimeTarget, "runtime">;

export type ChatSessionStatus =
  | "idle"
  | "starting"
  | "thinking"
  | "streaming"
  | "awaiting_user"
  | "reconnecting"
  | "error";

export interface ChatSessionSnapshot {
  taskId: string | null;
  runId: string | null;
  messages: Message[];
  pendingInterrupts: Interrupt[];
  status: ChatSessionStatus;
  error: string | null;
  unread: boolean;
}
