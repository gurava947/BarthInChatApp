// A stand-in for Supabase Auth on this computer, for tests only: any address signs in with any password of six characters.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
export const idOf = (email) => `00000000-0000-4000-8000-${createHash("sha256").update(email).digest("hex").slice(0, 12)}`;
const person = (email) => ({ id: idOf(email), aud: "authenticated", role: "authenticated", email, email_confirmed_at: "2026-01-01T00:00:00Z", phone: "", app_metadata: { provider: "email" }, user_metadata: { name: email.split("@")[0] }, identities: [], factors: [], created_at: "2026-01-01T00:00:00Z" });

/** An access token the way Supabase makes them, signed by nobody. */
export function tokenFor(email, device = "") {
  const now = Math.floor(Date.now() / 1000);
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: idOf(email), email, aud: "authenticated", role: "authenticated", iat: now, exp: now + 86_400, aal: "aal1", session_id: `session-${email}${device}`, amr: [{ method: "password", timestamp: now }] })}.c2lnbmF0dXJl`;
}
const session = (email) => ({ access_token: tokenFor(email), token_type: "bearer", expires_in: 86_400, expires_at: Math.floor(Date.now() / 1000) + 86_400, refresh_token: `refresh-${email}`, user: person(email) });

export function startAuth(port = 0) {
  const server = createServer(async (request, response) => {
    response.setHeader("Access-Control-Allow-Origin", request.headers.origin ?? "*");
    response.setHeader("Access-Control-Allow-Headers", "*, authorization, apikey, content-type, x-client-info, x-supabase-api-version");
    response.setHeader("Access-Control-Allow-Methods", "*");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    let text = "";
    for await (const part of request) text += part;
    const body = text ? JSON.parse(text) : {};
    const answer = (status, value) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    if (pathname === "/auth/v1/user") {
      const claims = (request.headers.authorization ?? "").split(" ")[1]?.split(".")[1];
      try { return answer(200, person(JSON.parse(Buffer.from(claims, "base64url").toString()).email)); } catch { return answer(401, { message: "bad token" }); }
    }
    if (pathname === "/auth/v1/token") {
      if (searchParams.get("grant_type") === "refresh_token") return answer(200, session(String(body.refresh_token).replace(/^refresh-/, "")));
      return answer(200, session(String(body.email).toLowerCase()));
    }
    return answer(200, {});
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

if (process.argv[1] === new URL(import.meta.url).pathname) startAuth(Number(process.env.PORT) || 4999).then(({ url }) => console.log(`auth at ${url}`));
