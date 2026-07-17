import { listNodeTasks, nodeApiConfigFromEnv } from "@introspection-template/chat-core/server";
import { runtimeTargets } from "@/lib/runtime-targets";
import { templateUserId } from "@/lib/template-user";

export async function GET(request: Request) {
  try {
    const targetKey = new URL(request.url).searchParams.get("targetKey");
    if (!targetKey) return new Response("Missing runtime target", { status: 400 });
    return Response.json(await listNodeTasks(nodeApiConfigFromEnv(runtimeTargets), targetKey, await templateUserId()));
  } catch (error) {
    console.error("Task list failed", error);
    return new Response(error instanceof Error ? error.message : "Could not list tasks", { status: 500 });
  }
}
