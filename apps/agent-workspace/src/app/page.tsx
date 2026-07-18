import { ChatApp } from "@introspection-template/chat-core";
import { getPublicTargets } from "@/lib/runtime-targets";
import { templateUser } from "@/lib/template-user";
import { UserMenu } from "@/lib/user-menu";

export default async function Home({ searchParams }: { searchParams: Promise<{ chat?: string; workspace?: string }> }) {
  const query = await searchParams;
  const user = await templateUser();
  const targets = await getPublicTargets();
  return <ChatApp account={<UserMenu email={user.email ?? "Account"} />} initialTargetKey={query.workspace} initialTaskId={query.chat} mode="workspace" targets={targets} title="Agent Workspace" />;
}
