// A server with encryption on, and devices that talk to it the way the app does (src/e2ee/engine.ts), for the encryption tests.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Engine, memoryKeep, roomOf } from "../../src/e2ee/engine.ts";
import { startAuth, tokenFor } from "./auth.mjs";
import { freePort } from "./port.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** INCHAT_TEST_DATABASE_URL runs it on Postgres, in the schema INCHAT_DB_SCHEMA, instead of on a file. */
export async function startWorld({ env = {}, port } = {}) {
  port ??= await freePort();
  const base = `http://127.0.0.1:${port}/api`;
  const folder = await mkdtemp(join(tmpdir(), "inchat-e2ee-"));
  const auth = await startAuth();
  const world = { base, folder, log: "", requests: [], pushed: [], tamper: null, people: new Map() };
  const pushService = createServer((request, response) => {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => { world.pushed.push(Buffer.concat(parts)); response.writeHead(201).end(); });
  });
  await new Promise((resolve) => pushService.listen(0, "127.0.0.1", resolve));
  world.pushOrigin = `http://127.0.0.1:${pushService.address().port}`;
  let server;
  const start = async (extra = {}) => {
    server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, INCHAT_E2EE: "1", INCHAT_GROUPS: "1", SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", INCHAT_PORT: String(port), HOST: "127.0.0.1", INCHAT_DB_PATH: join(folder, "db.sqlite"), INCHAT_UPLOAD_DIR: join(folder, "uploads"), INCHAT_PUSH_TEST_ORIGIN: world.pushOrigin, ...(process.env.INCHAT_TEST_DATABASE_URL ? { INCHAT_HOSTED: "1", DATABASE_URL: process.env.INCHAT_TEST_DATABASE_URL } : { INCHAT_HOSTED: "", DATABASE_URL: "" }), VERCEL: "", ...env, ...extra } });
    for (const stream of [server.stdout, server.stderr]) stream.on("data", (part) => { world.log += part; });
    for (let tries = 0; ; tries += 1) {
      if (await fetch(`${base}/health`).then((answer) => answer.ok, () => false)) break;
      assert.ok(tries < 60, `The server did not start:\n${world.log}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  };
  const end = () => new Promise((resolve) => { server.once("exit", resolve); server.kill(); });
  await start();
  /** The same server with the same data, and other settings. */
  world.restart = async (extra) => { await end(); await start(extra); };

  world.call = async (who, method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    world.requests.push(`${method} ${path} ${raw ? body.toString("latin1") : JSON.stringify(body ?? "")}`);
    const response = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${tokenFor(who.email, who.session ?? "")}`, ...(!raw && body !== undefined && { "Content-Type": "application/json" }), ...headers }, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
    const answer = (response.headers.get("content-type") ?? "").includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, body: world.tamper ? world.tamper(who, method, path, answer) ?? answer : answer };
  };
  /** A signed-in device of a person: its own session, keys and store. */
  world.device = async (name, session = "") => {
    const email = `${name}@test.app`;
    const { status, body } = await world.call({ email, session }, "POST", "/login", { name, email });
    assert.equal(status, 200, JSON.stringify(body));
    const device = { name, email, session, id: body.user.id, deviceId: body.device, kv: memoryKeep(), sent: 0, status: null };
    device.net = async (method, path, value) => {
      const answer = await world.call(device, method, `/e2ee${path}`, value);
      if (answer.status >= 300) throw Object.assign(new Error(answer.body.error), { status: answer.status, code: answer.body.code });
      return answer.body;
    };
    device.engine = new Engine(device.net, device.kv, () => undefined);
    device.status = await device.engine.start(device.id, device.deviceId);
    return device;
  };
  world.connect = async (one, other) => {
    const asked = await world.call(one, "POST", "/connection-requests", { senderId: one.id, recipientId: other.id });
    assert.equal(asked.status, 201);
    assert.ok((await world.call(other, "POST", `/connection-requests/${asked.body.id}/accept`, { userId: other.id })).status < 300);
  };
  world.members = async (who, chatId) => {
    const { body } = await world.call(who, "GET", `/bootstrap?userId=${who.id}&scope=core`);
    const chat = body.chats.find((item) => item.id === chatId);
    return { chat, others: (chat.group ? chat.group.members.map((member) => member.id) : [chatId]).filter((id) => id !== who.id), isGroup: Boolean(chat.group) };
  };
  /** Sends a sealed message as the app does and returns the server's id for it. */
  world.send = async (who, chatId, content, { mid = crypto.randomUUID(), mediaIds } = {}) => {
    const { others, isGroup } = await world.members(who, chatId);
    const begun = await world.call(who, "POST", "/e2ee/chats", { chatId });
    assert.equal(begun.status, 200, JSON.stringify(begun.body));
    const inside = { mid, rev: 0, at: Date.now(), kind: "text", ...content };
    const sealed = await who.engine.seal(roomOf(who.id, chatId, isGroup), others, isGroup, inside);
    const { status, body } = await world.call(who, "POST", "/messages", { senderId: who.id, recipientId: chatId, body: "", kind: "encrypted", clientId: mid, payload: { sealed, ...(mediaIds ? { mediaIds } : {}) } });
    assert.equal(status, 201, JSON.stringify(body));
    await who.engine.keepSent(roomOf(who.id, chatId, isGroup), body.id, sealed, inside);
    return { id: body.id, mid, sealed, inside };
  };
  /** What a device shows of a chat, after fetching what waits for it. */
  world.read = async (who, chatId, sync = true) => {
    if (sync) await who.engine.sync();
    const { chat, isGroup } = await world.members(who, chatId);
    const room = roomOf(who.id, chatId, isGroup);
    const items = chat.messages.filter((message) => message.kind === "encrypted" || message.notes).map((message) => ({ id: message.id, room, by: message.payload.by ?? who.id, sealed: message.payload.sealed, notes: message.notes }));
    return { chat, opened: await who.engine.open(items) };
  };
  /** Lets a new device in from an old one, pictures compared. */
  world.approve = async (fresh, old) => {
    await fresh.engine.askApproval();
    await old.engine.sync();
    const asked = old.engine.status().approvals[0];
    assert.equal(asked?.phase, "asked");
    await old.engine.acceptApproval(asked.id);
    for (let turn = 0; turn < 4; turn += 1) { await fresh.engine.sync(); await old.engine.sync(); }
    const [one, two] = [fresh.engine.status().approvals[0], old.engine.status().approvals[0]];
    assert.equal(one.phase, "compare");
    assert.deepEqual(one.emoji, two.emoji);
    await fresh.engine.confirmApproval(one.id);
    await old.engine.confirmApproval(two.id);
    for (let turn = 0; turn < 4; turn += 1) { await fresh.engine.sync(); await old.engine.sync(); }
  };
  /** Everything the server holds, wrote or passed on, as one text. */
  world.everything = async () => {
    const parts = [world.log, ...world.requests, ...world.pushed.map((part) => part.toString("latin1"))];
    const walk = async (at) => { for (const entry of await readdir(at, { withFileTypes: true })) entry.isDirectory() ? await walk(join(at, entry.name)) : parts.push((await readFile(join(at, entry.name)).catch((cause) => { if (cause.code === "ENOENT") return ""; throw cause; })).toString("latin1")); };
    await walk(folder);
    return parts.join("\n");
  };
  world.stop = async () => {
    auth.close(); pushService.close();
    await end();
    await rm(folder, { recursive: true, force: true });
  };
  return world;
}
