import { describe, expect, it } from "vitest";
import { ChatSessionRegistry } from "./session-registry";

describe("ChatSessionRegistry", () => {
  it("promotes an optimistic draft without replacing its live session", () => {
    const registry = new ChatSessionRegistry();
    const draft = registry.createDraft("coding");
    expect(registry.get(draft.key)).toBe(draft.session);

    expect(registry.promote(draft.key, "task-1")).toBe(draft.session);
    expect(registry.get(draft.key)).toBeNull();
    expect(registry.get("task-1")).toBe(draft.session);
    registry.dispose();
  });
});
