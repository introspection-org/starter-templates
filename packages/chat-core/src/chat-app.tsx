"use client";

import type { Message } from "@ag-ui/core";
import type { Task } from "@introspection-sdk/types";
import { QueryClient, QueryClientProvider, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Bot, Check, ChevronDown, Circle, Code2, Copy, Download, LoaderCircle, Mail, Menu, MessageSquare, Plus, Search, Send, Sparkles, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Streamdown } from "streamdown";
import { archiveTask, listTasks, loadTask } from "./client";
import { PendingInterruptPanel, type InterruptResponse } from "./pending-interrupt-panel";
import { ChatSessionRegistry } from "./session-registry";
import type { AgentChatSession } from "./session";
import type { ChatSessionSnapshot, PublicRuntimeTarget } from "./types";

export interface ChatAppProps {
  mode: "chat" | "workspace";
  targets: PublicRuntimeTarget[];
  initialTaskId?: string;
  initialTargetKey?: string;
  title?: string;
  account?: ReactNode;
}

const EMPTY_SNAPSHOT: ChatSessionSnapshot = {
  taskId: null,
  runId: null,
  messages: [],
  pendingInterrupts: [],
  status: "idle",
  error: null,
  unread: false,
};

const ACTIVE_TASK_STATUSES = new Set(["pending", "queued", "scheduled", "running", "awaiting_user"]);

function useSession(session: AgentChatSession | null): ChatSessionSnapshot {
  return useSyncExternalStore(
    session?.subscribe ?? (() => () => undefined),
    session?.getSnapshot ?? (() => EMPTY_SNAPSHOT),
    () => EMPTY_SNAPSHOT,
  );
}

function messageText(message: Message): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content
    .filter((part) => part.type === "text")
    .map((part) => "text" in part ? part.text : "")
    .join("\n");
}

function RuntimeIcon({ icon, size = 17 }: { icon?: PublicRuntimeTarget["icon"]; size?: number }) {
  if (icon === "code") return <Code2 size={size} />;
  if (icon === "mail") return <Mail size={size} />;
  if (icon === "search") return <Search size={size} />;
  if (icon === "sparkles") return <Sparkles size={size} />;
  return <Bot size={size} />;
}

function StatusDot({ snapshot, taskStatus }: { snapshot?: ChatSessionSnapshot; taskStatus?: string }) {
  const status = snapshot?.status ?? taskStatus;
  if (["starting", "thinking", "streaming", "reconnecting", "pending", "queued", "scheduled", "running"].includes(status ?? "")) {
    return <LoaderCircle aria-label="Running" className="status-running" size={13} />;
  }
  if (status === "awaiting_user") return <Circle aria-label="Needs input" className="status-input" fill="currentColor" size={9} />;
  if (status === "error" || status === "failed") return <Circle aria-label="Failed" className="status-error" fill="currentColor" size={9} />;
  if (snapshot?.unread) return <Circle aria-label="Completed" className="status-unread" fill="currentColor" size={9} />;
  return null;
}

function toolCallDetail(argsJson: string): string | null {
  if (!argsJson || argsJson === "{}") return null;
  try {
    const args = JSON.parse(argsJson) as Record<string, unknown>;
    if (typeof args.command === "string") return args.command;
    return JSON.stringify(args, null, 2);
  } catch {
    return argsJson;
  }
}

function toolCallLabel(tool: { function: { name: string; arguments: string } }): string {
  const name = tool.function.name.replaceAll("_", " ");
  if (tool.function.name !== "agent") return name;
  try {
    const args = JSON.parse(tool.function.arguments) as { name?: string; action?: string };
    if (args.name) return `agent → ${args.name}${args.action && args.action !== "start" ? ` (${args.action})` : ""}`;
  } catch { /* fall through to the bare name */ }
  return name;
}

function ToolRows({ message, toolResults }: { message: Message; toolResults: Map<string, string> }) {
  if (message.role !== "assistant" || !message.toolCalls?.length) return null;
  return (
    <div className="tool-rows">
      {message.toolCalls.map((tool) => {
        const detail = toolCallDetail(tool.function.arguments);
        const result = toolResults.get(tool.id);
        if (!detail && !result) {
          return (
            <div className="tool-row" key={tool.id}>
              <Check size={13} />
              <span>{toolCallLabel(tool)}</span>
            </div>
          );
        }
        return (
          <details className="tool-row expandable" key={tool.id}>
            <summary>
              <Check size={13} />
              <span>{toolCallLabel(tool)}</span>
              <ChevronDown className="tool-chevron" size={13} />
            </summary>
            <div className="tool-detail">
              {detail ? <pre>{detail}</pre> : null}
              {result ? <pre className="tool-result">{result}</pre> : null}
            </div>
          </details>
        );
      })}
    </div>
  );
}

function MessageActions({ text, downloadName }: { text: string; downloadName?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1_500);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = downloadName ?? "message.md";
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="message-actions">
      <button aria-label={copied ? "Copied" : "Copy"} onClick={() => void copy()} type="button">
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
      {downloadName ? (
        <button aria-label="Download" onClick={download} type="button"><Download size={14} /></button>
      ) : null}
    </div>
  );
}

function MessageView({ message, streaming, toolResults, actionsText }: { message: Message; streaming: boolean; toolResults: Map<string, string>; actionsText?: string }) {
  if (message.role === "tool" || message.role === "system" || message.role === "developer") return null;
  const text = messageText(message);
  if (message.role === "user") {
    return text ? (
      <div className="user-message-group">
        <div className="user-message">{text}</div>
        <MessageActions text={text} />
      </div>
    ) : null;
  }
  if (message.role !== "assistant") return null;
  return (
    <div className="assistant-message">
      {text ? (
        <Streamdown controls={{ code: false, table: false }} isAnimating={false} mode={streaming ? "streaming" : "static"}>
          {text}
        </Streamdown>
      ) : null}
      <ToolRows message={message} toolResults={toolResults} />
      {actionsText && !streaming ? <MessageActions downloadName={`${message.id}.md`} text={actionsText} /> : null}
    </div>
  );
}

function ChatComposer({ disabled, running, onCancel, onSend }: {
  disabled?: boolean;
  running: boolean;
  onCancel: () => void;
  onSend: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const prompt = value.trim();
    if (!prompt || disabled || running) return;
    setValue("");
    try {
      await onSend(prompt);
    } catch {
      setValue(prompt);
    }
  };
  return (
    <form className="composer" onSubmit={submit}>
      <textarea
        aria-label="Message"
        disabled={disabled}
        // Password managers inject attributes before React loads; don't fail hydration over them.
        suppressHydrationWarning
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder="Ask anything…"
        rows={3}
        value={value}
      />
      <button aria-label={running ? "Stop" : "Send"} className="send-button" disabled={!running && (!value.trim() || disabled)} onClick={running ? (event) => { event.preventDefault(); onCancel(); } : undefined} type={running ? "button" : "submit"}>
        {running ? <Square fill="currentColor" size={14} /> : <Send size={18} />}
      </button>
    </form>
  );
}

function ChatAppInner({ mode, targets, initialTaskId, initialTargetKey, title = "Agent", account }: ChatAppProps) {
  const queryClient = useQueryClient();
  const registryRef = useRef<ChatSessionRegistry | null>(null);
  if (!registryRef.current) registryRef.current = new ChatSessionRegistry((changedTarget) => {
    void queryClient.invalidateQueries({ queryKey: ["introspection", "tasks", changedTarget] });
  });
  const registry = registryRef.current;
  useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot);

  const defaultTarget = targets.find((target) => target.key === initialTargetKey) ?? targets[0];
  const [targetKey, setTargetKey] = useState(defaultTarget?.key ?? "");
  const [selectedKey, setSelectedKey] = useState<string | null>(initialTaskId ?? null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const taskQueries = useQueries({
    queries: targets.map((target) => ({
      queryKey: ["introspection", "tasks", target.key],
      queryFn: () => listTasks(target.key),
      refetchInterval: (query: { state: { data?: Task[] } }) => query.state.data?.some((task) => ACTIVE_TASK_STATUSES.has(task.status)) ? 5_000 : false,
      staleTime: 10_000,
    })),
  });
  const tasksByTarget = useMemo(() => Object.fromEntries(targets.map((target, index) => [target.key, taskQueries[index]?.data ?? []])) as Record<string, Task[]>, [targets, taskQueries]);
  const allTasks = useMemo(() => Object.values(tasksByTarget).flat(), [tasksByTarget]);
  const listedSelectedTask = selectedKey?.startsWith("draft:") ? null : allTasks.find((task) => task.id === selectedKey) ?? null;
  const taskListsSettled = taskQueries.every((query) => query.isFetched && !query.isFetching);
  const directTaskQuery = useQuery({
    enabled: Boolean(taskListsSettled && selectedKey && !selectedKey.startsWith("draft:") && !listedSelectedTask && targetKey),
    queryKey: ["introspection", "task", targetKey, selectedKey],
    queryFn: () => loadTask(targetKey, selectedKey!),
    retry: false,
    staleTime: 10_000,
  });
  const selectedTask = listedSelectedTask ?? directTaskQuery.data?.task ?? null;
  const selectedTaskTargetKey = selectedTask
    ? targets.find((target) => tasksByTarget[target.key]?.some((task) => task.id === selectedTask.id))?.key
    : undefined;
  const sessionTargetKey = selectedTaskTargetKey ?? targetKey;
  const selectedTarget = targets.find((target) => target.key === sessionTargetKey) ?? targets[0];
  const session = selectedTask
    ? registry.sessionFor(selectedTask, sessionTargetKey)
    : registry.get(selectedKey);
  const snapshot = useSession(session);
  const running = ["starting", "thinking", "streaming", "reconnecting"].includes(snapshot.status);
  const draftStarting = Boolean(selectedKey?.startsWith("draft:") && snapshot.status === "starting");
  const selectionLoading = Boolean(
    selectedKey
    && !selectedKey.startsWith("draft:")
    && !selectedTask
    && (!directTaskQuery.isFetched || directTaskQuery.isFetching),
  );
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const followOutputRef = useRef(true);
  const [resumeBusy, setResumeBusy] = useState(false);
  const pendingInterruptKey = snapshot.pendingInterrupts.map(({ id }) => id).join("|");
  const toolResults = useMemo(() => {
    const results = new Map<string, string>();
    for (const message of snapshot.messages) {
      if (message.role === "tool" && message.toolCallId) results.set(message.toolCallId, messageText(message));
    }
    return results;
  }, [snapshot.messages]);
  // One copy/download anchor per response: the last assistant message of each
  // consecutive run carries the actions, with every text segment aggregated.
  const responseActions = useMemo(() => {
    const anchors = new Map<string, string>();
    let segments: string[] = [];
    let anchorId: string | null = null;
    for (const message of snapshot.messages) {
      if (message.role === "user") {
        if (anchorId) anchors.set(anchorId, segments.join("\n\n"));
        segments = [];
        anchorId = null;
      } else if (message.role === "assistant") {
        const text = messageText(message);
        if (text) {
          segments.push(text);
          anchorId = message.id;
        }
      }
    }
    if (anchorId) anchors.set(anchorId, segments.join("\n\n"));
    return anchors;
  }, [snapshot.messages]);

  useEffect(() => {
    setResumeBusy(false);
  }, [pendingInterruptKey, selectedKey]);

  useEffect(() => () => registry.dispose(), [registry]);
  useEffect(() => {
    if (!sidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [sidebarOpen]);
  useEffect(() => {
    if (selectedTask && session) {
      const preloaded = directTaskQuery.data?.task.id === selectedTask.id ? directTaskQuery.data : undefined;
      void session.hydrate(selectedTask, preloaded);
    }
  }, [directTaskQuery.data, selectedTask, session]);
  useEffect(() => {
    session?.markRead();
    const query = new URLSearchParams();
    if (selectedKey && !selectedKey.startsWith("draft:")) query.set("chat", selectedKey);
    if (mode === "workspace" && targetKey) query.set("workspace", targetKey);
    window.history.replaceState(null, "", query.size ? `/?${query}` : "/");
  }, [mode, selectedKey, session, snapshot.unread, targetKey]);

  useEffect(() => {
    if (selectedTaskTargetKey && selectedTaskTargetKey !== targetKey) setTargetKey(selectedTaskTargetKey);
  }, [selectedTaskTargetKey, targetKey]);

  useEffect(() => {
    if (!selectedKey || selectedKey.startsWith("draft:") || selectedTask) return;
    if (registry.get(selectedKey)) return;
    if (directTaskQuery.isFetched && !directTaskQuery.isFetching) setSelectedKey(null);
  }, [directTaskQuery.isFetched, directTaskQuery.isFetching, registry, selectedKey, selectedTask]);

  useEffect(() => {
    if (selectedKey || !allTasks.length) return;
    const first = allTasks[0];
    setSelectedKey(first.id);
    const owningTarget = targets.find((target) => tasksByTarget[target.key]?.some((task) => task.id === first.id));
    if (owningTarget) setTargetKey(owningTarget.key);
  }, [allTasks, selectedKey, targets, tasksByTarget]);

  useEffect(() => {
    const loaded = directTaskQuery.data?.task;
    if (!loaded) return;
    queryClient.setQueryData<Task[]>(["introspection", "tasks", targetKey], (tasks = []) => (
      tasks.some((task) => task.id === loaded.id) ? tasks : [loaded, ...tasks]
    ));
  }, [directTaskQuery.data?.task, queryClient, targetKey]);

  useEffect(() => {
    followOutputRef.current = true;
    const frame = requestAnimationFrame(() => {
      const element = messagesRef.current;
      element?.scrollTo({ top: element.scrollHeight });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedKey]);

  useEffect(() => {
    if (!followOutputRef.current) return;
    const frame = requestAnimationFrame(() => {
      const element = messagesRef.current;
      element?.scrollTo({ top: element.scrollHeight });
    });
    return () => cancelAnimationFrame(frame);
  }, [snapshot.messages, snapshot.status]);

  const selectTask = (task: Task, nextTarget: string) => {
    if (draftStarting) return;
    registry.discardDraft(selectedKey);
    setTargetKey(nextTarget);
    setSelectedKey(task.id);
    setSidebarOpen(false);
  };
  const newChat = (nextTarget = targetKey) => {
    if (draftStarting) return;
    registry.discardDraft(selectedKey);
    const draft = registry.createDraft(nextTarget);
    setTargetKey(nextTarget);
    setSelectedKey(draft.key);
    setSidebarOpen(false);
  };
  const send = async (prompt: string) => {
    if (session && !selectedKey?.startsWith("draft:")) {
      await session.send(prompt);
      return;
    }
    const draft = session && selectedKey?.startsWith("draft:")
      ? { key: selectedKey, session }
      : registry.createDraft(targetKey);
    if (!selectedKey) setSelectedKey(draft.key);
    const task = await draft.session.start(prompt, prompt);
    registry.promote(draft.key, task.id);
    setSelectedKey(task.id);
  };
  const archive = async () => {
    if (!selectedTask) return;
    const listKey = ["introspection", "tasks", sessionTargetKey] as const;
    await queryClient.cancelQueries({ queryKey: listKey });
    await archiveTask(sessionTargetKey, selectedTask.id);
    queryClient.setQueryData<Task[]>(listKey, (tasks = []) => tasks.filter((task) => task.id !== selectedTask.id));
    registry.remove(selectedTask.id);
    setSelectedKey(null);
    await queryClient.invalidateQueries({ queryKey: listKey });
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-header">
          <div className="brand"><Sparkles size={18} /><span>{title}</span></div>
          <button aria-label="Close sidebar" className="icon-button mobile-only" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>
        {mode === "chat" ? (
          <div className="sidebar-section">
            <div className="section-heading">Chats</div>
            <button className="new-chat" disabled={draftStarting} onClick={() => newChat()}><Plus size={15} />New chat</button>
            <TaskList disabled={draftStarting} registry={registry} onSelect={(task) => selectTask(task, targets[0].key)} selectedKey={selectedKey} tasks={tasksByTarget[targets[0].key] ?? []} />
          </div>
        ) : (
          <div className="sidebar-section">
            <div className="section-heading">Workspaces</div>
            {targets.map((target) => (
              <WorkspaceGroup disabled={draftStarting} key={target.key} onNew={() => newChat(target.key)} onSelect={(task) => selectTask(task, target.key)} registry={registry} selectedKey={selectedKey} target={target} tasks={tasksByTarget[target.key] ?? []} />
            ))}
          </div>
        )}
      </aside>
      {sidebarOpen ? <button aria-label="Close sidebar backdrop" className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} /> : null}
      <main className="chat-main">
        <header className="chat-header">
          <button aria-label="Open sidebar" className="icon-button mobile-only" onClick={() => setSidebarOpen(true)}><Menu size={19} /></button>
          <div className="chat-heading">
            {mode === "workspace" && selectedTarget ? <RuntimeIcon icon={selectedTarget.icon} /> : <MessageSquare size={17} />}
            <span>{selectedTask?.title || selectedTarget?.label || "New chat"}</span>
          </div>
          <div className="header-actions">{selectedTask ? <button aria-label="Archive chat" className="icon-button" disabled={running} onClick={archive}><Archive size={17} /></button> : null}{account}</div>
        </header>
        <div className="messages" data-empty={!snapshot.messages.length} onScroll={(event) => {
          const element = event.currentTarget;
          followOutputRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }} ref={messagesRef} role="log">
          {selectionLoading ? <div className="empty-state"><LoaderCircle size={20} /><p>Loading conversation…</p></div> : !snapshot.messages.length ? (
            snapshot.error ? null : <div className="empty-state"><Sparkles size={25} /><h1>What can I help you with?</h1><p>Start a conversation with {selectedTarget?.label ?? "your agent"}.</p></div>
          ) : snapshot.messages.map((message, index) => (
            <MessageView actionsText={responseActions.get(message.id)} key={message.id} message={message} streaming={snapshot.status === "streaming" && index === snapshot.messages.length - 1} toolResults={toolResults} />
          ))}
          {snapshot.status === "thinking" || snapshot.status === "starting" ? <div className="thinking"><LoaderCircle size={15} />Thinking…</div> : null}
          {taskQueries.find((query) => query.error)?.error ? <div className="error-banner">Could not load chats: {taskQueries.find((query) => query.error)?.error?.message}</div> : null}
          {snapshot.error ? <div className="error-banner">{snapshot.error}{snapshot.runId ? <button className="button secondary" onClick={() => void session?.reconnect()}>Reconnect</button> : null}</div> : null}
        </div>
        <div aria-live="polite" className="sr-only">{snapshot.status === "awaiting_user" ? "Agent needs your input" : snapshot.status === "error" ? "Agent run failed" : snapshot.status === "idle" && snapshot.unread ? "Agent response complete" : ""}</div>
        <div className="composer-wrap">
          {mode === "workspace" && selectedTarget ? <div className="context-chip"><RuntimeIcon icon={selectedTarget.icon} size={14} />{selectedTarget.label}</div> : null}
          {snapshot.pendingInterrupts.length ? (
            <PendingInterruptPanel
              busy={resumeBusy}
              interrupts={snapshot.pendingInterrupts}
              key={pendingInterruptKey}
              onResume={(responses: Record<string, InterruptResponse>) => {
                setResumeBusy(true);
                void session?.respondAll(responses);
              }}
            />
          ) : (
            <>
              <ChatComposer disabled={selectionLoading || !targetKey || snapshot.status === "awaiting_user" || Boolean(snapshot.error && snapshot.runId)} key={selectedKey ?? "new"} onCancel={() => void session?.cancel()} onSend={send} running={running} />
              <div className="composer-hint">Enter to send · Shift + Enter for a new line</div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function TaskRow({ disabled, registry, selected, task, onSelect }: { disabled: boolean; registry: ChatSessionRegistry; selected: boolean; task: Task; onSelect: () => void }) {
  const snapshot = useSession(registry.get(task.id));
  return <button className={`task-row ${selected ? "selected" : ""}`} disabled={disabled} onClick={onSelect}><span>{task.title || "Untitled chat"}</span><StatusDot snapshot={snapshot.taskId ? snapshot : undefined} taskStatus={task.status} /></button>;
}

function TaskList({ disabled, registry, tasks, selectedKey, onSelect }: { disabled: boolean; registry: ChatSessionRegistry; tasks: Task[]; selectedKey: string | null; onSelect: (task: Task) => void }) {
  return <div className="task-list">{tasks.map((task) => <TaskRow disabled={disabled} key={task.id} onSelect={() => onSelect(task)} registry={registry} selected={selectedKey === task.id} task={task} />)}</div>;
}

function WorkspaceGroup({ disabled, target, tasks, registry, selectedKey, onNew, onSelect }: { disabled: boolean; target: PublicRuntimeTarget; tasks: Task[]; registry: ChatSessionRegistry; selectedKey: string | null; onNew: () => void; onSelect: (task: Task) => void }) {
  const [open, setOpen] = useState(true);
  return <section className="workspace-group"><div className="workspace-heading"><button aria-expanded={open} className="workspace-toggle" onClick={() => setOpen((value) => !value)}><ChevronDown className={open ? "" : "collapsed"} size={14} /><RuntimeIcon icon={target.icon} /><span>{target.label}</span></button><button aria-label={`New chat in ${target.label}`} className="workspace-add" disabled={disabled} onClick={onNew}><Plus size={14} /></button></div>{open ? <TaskList disabled={disabled} onSelect={onSelect} registry={registry} selectedKey={selectedKey} tasks={tasks} /> : null}</section>;
}

export function ChatApp(props: ChatAppProps) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } }));
  return <QueryClientProvider client={queryClient}><ChatAppInner {...props} /></QueryClientProvider>;
}
