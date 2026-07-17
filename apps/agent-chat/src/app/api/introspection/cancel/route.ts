import { cancelNodeRun, nodeApiConfigFromEnv } from "@introspection-template/chat-core/server";
import { runtimeTargets } from "@/lib/runtime-targets";
import { routeErrorResponse, templateUserId } from "@/lib/template-user";

export async function POST(request: Request) {
  try {
    const { targetKey, taskId, runId } = await request.json() as { targetKey?: string; taskId?: string; runId?: string };
    if (!targetKey || !taskId || !runId) return new Response("Missing run", { status: 400 });
    await cancelNodeRun(nodeApiConfigFromEnv(runtimeTargets), targetKey, taskId, runId, await templateUserId());
    return new Response(null, { status: 204 });
  } catch (error) {
    return routeErrorResponse(error, "Could not cancel run");
  }
}
