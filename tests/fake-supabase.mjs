import { createServer } from "node:http";
import { createSign, generateKeyPairSync } from "node:crypto";

const port = Number(process.env.PORT || 3210);
const user = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "engineer@example.com",
  email_confirmed_at: new Date().toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
};

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", use: "sig", alg: "RS256" };
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const unsignedToken = `${encode({ alg: "RS256", typ: "JWT", kid: "test-key" })}.${encode({ sub: user.id, aud: "authenticated", role: "authenticated", email: user.email, iss: `http://127.0.0.1:${port}/auth/v1`, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}`;
const signer = createSign("RSA-SHA256");
signer.update(unsignedToken);
const accessToken = `${unsignedToken}.${signer.sign(privateKey).toString("base64url")}`;
const session = { access_token: accessToken, refresh_token: "test-refresh-token", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };

function json(response, status, body) {
  response.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "content-type": "application/json",
  });
  response.end(JSON.stringify(body));
}

createServer((request, response) => {
  if (request.method === "OPTIONS") return json(response, 200, {});
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  if (request.method === "POST" && url.pathname === "/auth/v1/token") return json(response, 200, session);
  if (request.method === "POST" && url.pathname === "/auth/v1/signup") return json(response, 200, session);
  if (request.method === "POST" && url.pathname === "/auth/v1/logout") return json(response, 200, {});
  if (request.method === "GET" && url.pathname === "/auth/v1/.well-known/jwks.json") return json(response, 200, { keys: [publicJwk] });
  if (request.method === "GET" && url.pathname === "/auth/v1/user") {
    return request.headers.authorization?.startsWith("Bearer ") ? json(response, 200, user) : json(response, 401, { message: "Auth session missing" });
  }
  return json(response, 404, { message: `Unhandled ${request.method} ${url.pathname}` });
}).listen(port, "127.0.0.1", () => console.log(`Fake Supabase listening on ${port}`));
