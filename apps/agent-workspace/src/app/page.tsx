import { ChatApp } from "@introspection-template/chat-core";
import { publicTargets } from "@/lib/runtime-targets";
import { templateUser } from "@/lib/template-user";
import { UserMenu } from "@/lib/user-menu";

export default async function Home({ searchParams }: { searchParams: Promise<{ chat?: string; workspace?: string }> }) {
  const query = await searchParams;
  const user = await templateUser();
  return <ChatApp account={<UserMenu email={user.email ?? "Account"} />} initialTargetKey={query.workspace} initialTaskId={query.chat} mode="workspace" targets={publicTargets} title="Agent Workspace" />;
}
