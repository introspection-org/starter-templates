import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function createAnonymousIdentity(secret: string): string {
  const userId = crypto.randomUUID();
  return `${userId}.${signature(userId, secret)}`;
}

export function readAnonymousIdentity(cookie: string | undefined, secret: string): string | null {
  if (!cookie) return null;
  const [userId, supplied] = cookie.split(".");
  if (!userId || !supplied) return null;
  const expected = signature(userId, secret);
  const left = Buffer.from(supplied);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  return userId;
}
