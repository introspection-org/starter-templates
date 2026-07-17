import { ChatApp } from "@introspection-template/chat-core";
import { publicTargets } from "@/lib/runtime-targets";
import { templateUser } from "@/lib/template-user";
import { UserMenu } from "@/lib/user-menu";

export default async function Home({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const query = await searchParams;
  const user = await templateUser();
  return <ChatApp account={<UserMenu email={user.email ?? "Account"} />} initialTaskId={query.chat} mode="chat" targets={publicTargets} title="Agent Chat" />;
}
