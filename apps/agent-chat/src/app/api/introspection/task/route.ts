import { archiveNodeTask, loadNodeTask, nodeApiConfigFromEnv } from "@introspection-template/chat-core/server";
import { runtimeTargets } from "@/lib/runtime-targets";
import { templateUserId } from "@/lib/template-user";

function params(request: Request) {
  const query = new URL(request.url).searchParams;
  return { targetKey: query.get("targetKey"), taskId: query.get("taskId") };
}

export async function GET(request: Request) {
  try {
    const { targetKey, taskId } = params(request);
    if (!targetKey || !taskId) return new Response("Missing task", { status: 400 });
    return Response.json(await loadNodeTask(nodeApiConfigFromEnv(runtimeTargets), targetKey, taskId, await templateUserId()));
  } catch (error) {
    console.error("Task load failed", error);
    return new Response(error instanceof Error ? error.message : "Could not load task", { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const { targetKey, taskId } = params(request);
    if (!targetKey || !taskId) return new Response("Missing task", { status: 400 });
    await archiveNodeTask(nodeApiConfigFromEnv(runtimeTargets), targetKey, taskId, await templateUserId());
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Task archive failed", error);
    return new Response(error instanceof Error ? error.message : "Could not archive task", { status: 500 });
  }
}
