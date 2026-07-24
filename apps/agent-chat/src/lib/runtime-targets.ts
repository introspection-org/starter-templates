import type { PublicRuntimeTarget, RuntimeTarget } from "@introspection-template/chat-core";
/**
 * The single chat target. Runtime selection is explicit so startup never
 * depends on list ordering or silently changes when another Runtime deploys.
 */
export async function getRuntimeTargets(): Promise<RuntimeTarget[]> {
  const runtime = process.env.INTROSPECTION_RUNTIME?.trim();
  if (!runtime) throw new Error("Missing INTROSPECTION_RUNTIME");
  return [
    {
      key: "agent",
      label: process.env.INTROSPECTION_AGENT_LABEL?.trim() || "Coding Agent",
      runtime,
      description: "A general-purpose coding agent",
      icon: "code",
    },
  ];
}

export async function getPublicTargets(): Promise<PublicRuntimeTarget[]> {
  return (await getRuntimeTargets()).map(({ key, label, description, icon }) => ({
    key,
    label,
    description,
    icon,
  }));
}
