import { createAnonymousIdentity, readAnonymousIdentity } from "@introspection-template/chat-core/server";
import { cookies } from "next/headers";

const IDENTITY_COOKIE = "introspection_template_identity";

export async function templateUserId(): Promise<string> {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters");
  const cookieStore = await cookies();
  let signedIdentity = cookieStore.get(IDENTITY_COOKIE)?.value;
  let userId = readAnonymousIdentity(signedIdentity, secret);
  if (!userId) {
    signedIdentity = createAnonymousIdentity(secret);
    userId = readAnonymousIdentity(signedIdentity, secret);
    cookieStore.set(IDENTITY_COOKIE, signedIdentity, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  if (!userId) throw new Error("Could not establish application identity");
  return userId;
}
