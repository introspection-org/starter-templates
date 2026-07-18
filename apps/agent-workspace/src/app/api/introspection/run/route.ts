import { attachNodeRunResponse, nodeApiConfigFromEnv, startNodeRunResponse, type StartNodeRunInput } from "@introspection-template/chat-core/server";
import { getRuntimeTargets } from "@/lib/runtime-targets";
import { routeErrorResponse, templateUserId } from "@/lib/template-user";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const input = await request.json() as StartNodeRunInput;
    if (!input.targetKey) return new Response("Missing runtime target", { status: 400 });
    return await startNodeRunResponse(nodeApiConfigFromEnv(await getRuntimeTargets()), input, await templateUserId());
  } catch (error) {
    return routeErrorResponse(error, "Could not start run");
  }
}

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const targetKey = query.get("targetKey");
    const taskId = query.get("taskId");
    const runId = query.get("runId");
    if (!targetKey || !taskId || !runId) return new Response("Missing run", { status: 400 });
    return await attachNodeRunResponse(nodeApiConfigFromEnv(await getRuntimeTargets()), targetKey, taskId, runId, await templateUserId());
  } catch (error) {
    return routeErrorResponse(error, "Could not attach run");
  }
}
