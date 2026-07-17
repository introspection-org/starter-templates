import { templateUserId } from "@/lib/template-user";

export async function GET() {
  try {
    await templateUserId();
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Identity bootstrap failed", error);
    return new Response("Could not establish application identity", { status: 500 });
  }
}
