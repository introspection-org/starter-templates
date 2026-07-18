import type { PublicRuntimeTarget, RuntimeTarget } from "@introspection-template/chat-core";
import { discoverNodeRuntimeTargets } from "@introspection-template/chat-core/server";

/**
 * The single chat target. `INTROSPECTION_RUNTIME` pins an explicit runtime;
 * without it, the first active runtime in the configured project is
 * discovered through the platform (`client.runtimes.list`). The target key
 * stays `"agent"` either way so existing task history keeps its workspace.
 */
export async function getRuntimeTargets(): Promise<RuntimeTarget[]> {
  const pinned = process.env.INTROSPECTION_RUNTIME?.trim();
  if (pinned) {
    return [{
      key: "agent",
      label: process.env.INTROSPECTION_AGENT_LABEL?.trim() || "Coding Agent",
      runtime: pinned,
      description: "A general-purpose coding agent",
      icon: "code",
    }];
  }
  const cpUrl = process.env.INTROSPECTION_CP_URL?.trim().replace(/\/+$/, "");
  const token = process.env.INTROSPECTION_TOKEN?.trim();
  if (!cpUrl || !token) throw new Error("Missing Introspection API-key configuration");
  const discovered = await discoverNodeRuntimeTargets({
    cpUrl,
    project: process.env.INTROSPECTION_PROJECT?.trim(),
    token,
  });
  const first = discovered[0];
  if (!first) throw new Error("No active runtimes found for this project. Deploy a runtime or set INTROSPECTION_RUNTIME.");
  return [{ ...first, key: "agent" }];
}

export async function getPublicTargets(): Promise<PublicRuntimeTarget[]> {
  return (await getRuntimeTargets()).map(({ key, label, description, icon }) => ({ key, label, description, icon }));
}
