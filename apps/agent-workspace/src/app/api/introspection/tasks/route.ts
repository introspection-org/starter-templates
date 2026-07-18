import { listNodeTasks, nodeApiConfigFromEnv } from "@introspection-template/chat-core/server";
import { getRuntimeTargets } from "@/lib/runtime-targets";
import { routeErrorResponse, templateUserId } from "@/lib/template-user";

export async function GET(request: Request) {
  try {
    const targetKey = new URL(request.url).searchParams.get("targetKey");
    if (!targetKey) return new Response("Missing runtime target", { status: 400 });
    return Response.json(await listNodeTasks(nodeApiConfigFromEnv(await getRuntimeTargets()), targetKey, await templateUserId()));
  } catch (error) {
    return routeErrorResponse(error, "Could not list tasks");
  }
}
