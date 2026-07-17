"use client";

import type { Task } from "@introspection-sdk/types";
import { createStore } from "zustand/vanilla";
import { AgentChatSession } from "./session";

interface RegistryState {
  version: number;
}

export class ChatSessionRegistry {
  readonly store = createStore<RegistryState>(() => ({ version: 0 }));
  private readonly sessions = new Map<string, AgentChatSession>();
  private readonly subscriptions = new Map<string, () => void>();

  subscribe = this.store.subscribe;
  getSnapshot = this.store.getState;

  createDraft(targetKey: string): { key: string; session: AgentChatSession } {
    const key = `draft:${crypto.randomUUID()}`;
    const session = new AgentChatSession(targetKey);
    this.bind(key, session);
    return { key, session };
  }

  promote(draftKey: string, taskId: string): AgentChatSession {
    const session = this.sessions.get(draftKey);
    if (!session) throw new Error("Draft session was lost");
    this.unbind(draftKey, false);
    this.bind(taskId, session);
    return session;
  }

  sessionFor(task: Task, targetKey: string): AgentChatSession {
    const existing = this.sessions.get(task.id);
    if (existing) return existing;
    const session = new AgentChatSession(targetKey);
    this.bind(task.id, session);
    return session;
  }

  get(key: string | null): AgentChatSession | null {
    return key ? this.sessions.get(key) ?? null : null;
  }

  discardDraft(key: string | null): void {
    if (!key?.startsWith("draft:")) return;
    this.unbind(key, true);
    this.bump();
  }

  remove(key: string): void {
    this.unbind(key, true);
    this.bump();
  }

  status(taskId: string) {
    return this.sessions.get(taskId)?.getSnapshot();
  }

  private bind(key: string, session: AgentChatSession): void {
    this.sessions.set(key, session);
    this.subscriptions.set(key, session.subscribe(() => this.bump()));
  }

  private unbind(key: string, dispose: boolean): void {
    this.subscriptions.get(key)?.();
    this.subscriptions.delete(key);
    const session = this.sessions.get(key);
    this.sessions.delete(key);
    if (dispose) session?.dispose();
  }

  private bump(): void {
    this.store.setState(({ version }) => ({ version: version + 1 }));
  }

  dispose(): void {
    this.subscriptions.forEach((unsubscribe) => unsubscribe());
    this.subscriptions.clear();
    this.sessions.forEach((session) => session.dispose());
    this.sessions.clear();
    this.bump();
  }
}
