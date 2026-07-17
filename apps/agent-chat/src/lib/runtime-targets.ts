import type { PublicRuntimeTarget, RuntimeTarget } from "@introspection-template/chat-core";

export const runtimeTargets: RuntimeTarget[] = [{
  key: "agent",
  label: process.env.INTROSPECTION_AGENT_LABEL?.trim() || "Coding Agent",
  runtime: process.env.INTROSPECTION_RUNTIME?.trim() || "coding-agent",
  description: "A general-purpose coding agent",
  icon: "code",
}];

export const publicTargets: PublicRuntimeTarget[] = runtimeTargets.map(({ key, label, description, icon }) => ({ key, label, description, icon }));
