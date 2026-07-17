import type { PublicRuntimeTarget, RuntimeTarget } from "@introspection-template/chat-core";

const fallback: RuntimeTarget[] = [{
  key: "coding",
  label: "Coding Agent",
  runtime: process.env.INTROSPECTION_RUNTIME?.trim() || "coding-agent",
  description: "Build, review, and debug software",
  icon: "code",
}];

function configuredTargets(): RuntimeTarget[] {
  const value = process.env.INTROSPECTION_WORKSPACES_JSON?.trim();
  if (!value) return fallback;
  const parsed = JSON.parse(value) as RuntimeTarget[];
  if (!Array.isArray(parsed) || !parsed.length) throw new Error("INTROSPECTION_WORKSPACES_JSON must contain at least one workspace");
  const keys = new Set<string>();
  for (const target of parsed) {
    if (!target || typeof target !== "object" || typeof target.key !== "string" || !target.key.trim() || typeof target.label !== "string" || !target.label.trim() || typeof target.runtime !== "string" || !target.runtime.trim()) {
      throw new Error("Each workspace needs non-empty string key, label, and runtime values");
    }
    if (keys.has(target.key)) throw new Error(`Workspace key must be unique: ${target.key}`);
    keys.add(target.key);
    if (target.icon && !["bot", "code", "search", "sparkles"].includes(target.icon)) throw new Error(`Unsupported workspace icon: ${target.icon}`);
  }
  return parsed;
}

export const runtimeTargets = configuredTargets();
export const publicTargets: PublicRuntimeTarget[] = runtimeTargets.map(({ key, label, description, icon }) => ({ key, label, description, icon }));
