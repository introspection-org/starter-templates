import type { PublicRuntimeTarget, RuntimeTarget } from "@introspection-template/chat-core";
import { discoverNodeRuntimeTargets } from "@introspection-template/chat-core/server";

const ICONS = ["bot", "code", "mail", "search", "sparkles"] as const;

function configuredTargets(): RuntimeTarget[] | null {
  const value = process.env.INTROSPECTION_WORKSPACES_JSON?.trim();
  if (!value) return null;
  const parsed = JSON.parse(value) as RuntimeTarget[];
  if (!Array.isArray(parsed) || !parsed.length) throw new Error("INTROSPECTION_WORKSPACES_JSON must contain at least one workspace");
  const keys = new Set<string>();
  for (const target of parsed) {
    if (!target || typeof target !== "object" || typeof target.key !== "string" || !target.key.trim() || typeof target.label !== "string" || !target.label.trim() || typeof target.runtime !== "string" || !target.runtime.trim()) {
      throw new Error("Each workspace needs non-empty string key, label, and runtime values");
    }
    if (keys.has(target.key)) throw new Error(`Workspace key must be unique: ${target.key}`);
    keys.add(target.key);
    if (target.icon && !ICONS.includes(target.icon)) throw new Error(`Unsupported workspace icon: ${target.icon}`);
  }
  return parsed;
}

/**
 * Workspace targets. `INTROSPECTION_WORKSPACES_JSON` pins an explicit
 * allowlist; without it, every active runtime in the configured project is
 * discovered through the platform (`client.runtimes.list`), so the sidebar
 * reflects what is actually deployed.
 */
export async function getRuntimeTargets(): Promise<RuntimeTarget[]> {
  const configured = configuredTargets();
  if (configured) return configured;
  const cpUrl = process.env.INTROSPECTION_CP_URL?.trim().replace(/\/+$/, "");
  const token = process.env.INTROSPECTION_TOKEN?.trim();
  if (!cpUrl || !token) throw new Error("Missing Introspection API-key configuration");
  const targets = await discoverNodeRuntimeTargets({
    cpUrl,
    project: process.env.INTROSPECTION_PROJECT?.trim(),
    token,
  });
  if (!targets.length) throw new Error("No active runtimes found for this project. Deploy a runtime or set INTROSPECTION_WORKSPACES_JSON.");
  return targets;
}

export async function getPublicTargets(): Promise<PublicRuntimeTarget[]> {
  return (await getRuntimeTargets()).map(({ key, label, description, icon }) => ({ key, label, description, icon }));
}
