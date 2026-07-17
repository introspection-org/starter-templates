import { ChatApp } from "@introspection-template/chat-core";
import { publicTargets } from "@/lib/runtime-targets";

export default async function Home({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const query = await searchParams;
  return <ChatApp initialTaskId={query.chat} mode="chat" targets={publicTargets} title="Agent Chat" />;
}
