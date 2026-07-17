import { createClient } from "@/lib/supabase/server";

interface TemplateUser {
  id: string;
  email?: string;
}

export class AuthenticationRequiredError extends Error {
  constructor() {
    super("Authentication required");
    this.name = "AuthenticationRequiredError";
  }
}

export async function templateUser(): Promise<TemplateUser> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) throw new AuthenticationRequiredError();
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
}

export async function templateUserId(): Promise<string> {
  return (await templateUser()).id;
}

export function routeErrorResponse(error: unknown, fallback: string): Response {
  if (error instanceof AuthenticationRequiredError) return new Response(error.message, { status: 401 });
  console.error(fallback, error);
  return new Response(error instanceof Error ? error.message : fallback, { status: 500 });
}
