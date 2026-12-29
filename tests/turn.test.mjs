// Passwords for our own call relay (server/turn.mjs), made the way coturn checks them, and who GET /api/turn gives them to.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { turnCredential, turnSeconds, turnServers } from "../server/turn.mjs";
import { startAuth, tokenFor } from "./helpers/auth.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const secret = "only-for-tests";
const email = "anil@test.app";
const signedIn = { headers: { Authorization: `Bearer ${tokenFor(email)}` } };
const relayUrls = ["turn:turn.example.com:3478?transport=udp", "turn:turn.example.com:3478?transport=tcp", "turns:turn.example.com:5349?transport=tcp"];
const servers = [];
let folder, auth, base, userId;

/** The real server on an empty database of its own; `env` decides about sign-in and the relay. Gives back its API address. */
async function start(name, port, env) {
  const server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, INCHAT_LIMITS: "off", SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", INCHAT_PORT: String(port), HOST: "127.0.0.1", INCHAT_DB_PATH: join(folder, `${name}.sqlite`), INCHAT_UPLOAD_DIR: join(folder, name), INCHAT_HOSTED: "", DATABASE_URL: "", VERCEL: "", ...env } });
  servers.push(server);
  let log = "";
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (part) => { log += part; });
  const api = `http://127.0.0.1:${port}/api`;
  for (let tries = 0; !(await fetch(`${api}/health`).then((answer) => answer.ok, () => false)); tries += 1) {
    assert.ok(tries < 60, `The server did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return api;
}
async function signIn(api) {
  const response = await fetch(`${api}/login`, { method: "POST", headers: { ...signedIn.headers, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Anil", email }) });
  assert.equal(response.status, 200);
  return (await response.json()).user.id;
}

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "inchat-turn-"));
  auth = await startAuth();
  base = await start("relay", 4100 + (process.pid % 100), { TURN_HOST: "turn.example.com", TURN_SECRET: secret });
  userId = await signIn(base);
});
after(async () => {
  // Windows does not let a database go while its server still runs.
  await Promise.all(servers.map((server) => server.exitCode ?? server.signalCode ?? new Promise((resolve) => { server.once("exit", resolve); server.kill(); })));
  auth?.close();
  await rm(folder, { recursive: true, force: true });
});

test("a relay password is what coturn works out with use-auth-secret, and lasts an hour", () => {
  // The expected value is from `openssl dgst -sha1 -hmac only-for-tests -binary | openssl base64` of the user name.
  assert.deepEqual(turnCredential(secret, "user-1", Date.parse("2026-01-01T00:00:00Z")), { username: "1767229200:user-1", credential: "t09uI06o9VKk2tois9ktl13YRTM=" });
  assert.equal(turnSeconds, 60 * 60);
});

test("the relay is offered over UDP, TCP and TLS on 5349", () => {
  const [stun, relay] = turnServers("turn.example.com", secret, "user-1");
  assert.deepEqual(stun, { urls: ["stun:turn.example.com:3478"] });
  assert.deepEqual(relay.urls, relayUrls);
  // A port written in TURN_HOST replaces 3478; TLS stays on 5349.
  assert.deepEqual(turnServers("turn.example.com:443", secret, "user-1")[1].urls, ["turn:turn.example.com:443?transport=udp", "turn:turn.example.com:443?transport=tcp", "turns:turn.example.com:5349?transport=tcp"]);
});

test("only a signed-in person is given a relay password, with their own id in it", async () => {
  const stranger = await fetch(`${base}/turn`);
  assert.equal(stranger.status, 401);
  assert.equal((await stranger.json()).iceServers, undefined);
  const from = Math.floor(Date.now() / 1000);
  const response = await fetch(`${base}/turn`, signedIn);
  const to = Math.floor(Date.now() / 1000);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const { iceServers, ttl } = await response.json();
  assert.equal(ttl, 60 * 60);
  const [, relay] = iceServers;
  assert.deepEqual(relay.urls, relayUrls);
  const [expires, id] = relay.username.split(":");
  assert.equal(id, String(userId));
  assert.ok(Number(expires) >= from + 60 * 60 && Number(expires) <= to + 60 * 60, relay.username);
  assert.equal(relay.credential, createHmac("sha1", secret).update(relay.username).digest("base64"));
  assert.ok(!JSON.stringify(iceServers).includes(secret));
});

test("without TURN_HOST and TURN_SECRET there is no relay, and calls keep to STUN", async () => {
  const api = await start("stun", 4200 + (process.pid % 100), { TURN_HOST: "", TURN_SECRET: "" });
  await signIn(api);
  assert.deepEqual(await (await fetch(`${api}/turn`, signedIn)).json(), { iceServers: [], ttl: 0 });
});

test("where there is no sign-in at all, no password is given out", async () => {
  const api = await start("open", 4300 + (process.pid % 100), { SUPABASE_URL: "", VITE_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_URL: "", TURN_HOST: "turn.example.com", TURN_SECRET: secret });
  assert.equal((await fetch(`${api}/turn`)).status, 401);
});
