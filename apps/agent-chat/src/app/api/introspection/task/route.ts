import { archiveNodeTask, loadNodeTask, nodeApiConfigFromEnv } from "@introspection-template/chat-core/server";
import { getRuntimeTargets } from "@/lib/runtime-targets";
import { routeErrorResponse, templateUserId } from "@/lib/template-user";

function params(request: Request) {
  const query = new URL(request.url).searchParams;
  return { targetKey: query.get("targetKey"), taskId: query.get("taskId") };
}

export async function GET(request: Request) {
  try {
    const { targetKey, taskId } = params(request);
    if (!targetKey || !taskId) return new Response("Missing task", { status: 400 });
    return Response.json(await loadNodeTask(nodeApiConfigFromEnv(await getRuntimeTargets()), targetKey, taskId, await templateUserId()));
  } catch (error) {
    return routeErrorResponse(error, "Could not load task");
  }
}

export async function DELETE(request: Request) {
  try {
    const { targetKey, taskId } = params(request);
    if (!targetKey || !taskId) return new Response("Missing task", { status: 400 });
    await archiveNodeTask(nodeApiConfigFromEnv(await getRuntimeTargets()), targetKey, taskId, await templateUserId());
    return new Response(null, { status: 204 });
  } catch (error) {
    return routeErrorResponse(error, "Could not archive task");
  }
}
