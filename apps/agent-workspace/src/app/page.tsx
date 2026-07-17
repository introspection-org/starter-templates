import { ChatApp } from "@introspection-template/chat-core";
import { publicTargets } from "@/lib/runtime-targets";

export default async function Home({ searchParams }: { searchParams: Promise<{ chat?: string; workspace?: string }> }) {
  const query = await searchParams;
  return <ChatApp initialTargetKey={query.workspace} initialTaskId={query.chat} mode="workspace" targets={publicTargets} title="Agent Workspace" />;
}
