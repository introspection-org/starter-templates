import { attachNodeRunResponse, nodeApiConfigFromEnv, startNodeRunResponse, type StartNodeRunInput } from "@introspection-template/chat-core/server";
import { runtimeTargets } from "@/lib/runtime-targets";
import { templateUserId } from "@/lib/template-user";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const input = await request.json() as StartNodeRunInput;
    if (!input.targetKey) return new Response("Missing runtime target", { status: 400 });
    return await startNodeRunResponse(nodeApiConfigFromEnv(runtimeTargets), input, await templateUserId());
  } catch (error) {
    console.error("Run start failed", error);
    return new Response(error instanceof Error ? error.message : "Could not start run", { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const targetKey = query.get("targetKey");
    const taskId = query.get("taskId");
    const runId = query.get("runId");
    if (!targetKey || !taskId || !runId) return new Response("Missing run", { status: 400 });
    return await attachNodeRunResponse(nodeApiConfigFromEnv(runtimeTargets), targetKey, taskId, runId, await templateUserId());
  } catch (error) {
    console.error("Run attach failed", error);
    return new Response(error instanceof Error ? error.message : "Could not attach run", { status: 500 });
  }
}
