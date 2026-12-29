// Server side findings of the audit after 1.24.0: times in the server's own zone, reading past what was shown,
// disappearing messages that left their files, and news and presence that went to everyone.
import assert from "node:assert/strict";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { after, before, test } from "node:test";
import { createLimits } from "../server/limits.mjs";
import { createS3Store } from "../server/media-store.mjs";
import pg from "pg";
import { io } from "socket.io-client";
import { tokenFor } from "./helpers/auth.mjs";
import { startWorld } from "./helpers/e2ee.mjs";

// Tests that listen on sockets, or read the SQLite file, have no meaning on Postgres, where the server runs as hosted.
const local = { skip: process.env.INCHAT_TEST_DATABASE_URL ? "needs the local server" : false };
const hosted = { skip: process.env.INCHAT_TEST_DATABASE_URL ? false : "the hosted server runs on Postgres" };
// On the hosted server the minute's tidying runs every moment here, so a test can see it happen.
const quickMinutes = "data:text/javascript," + encodeURIComponent("const every = setInterval; globalThis.setInterval = (run, ms, ...rest) => every(run, ms === 60_000 ? 200 : ms, ...rest);");

let world, anil, bhavya;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
const boot = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body;
const chatOf = async (who, id) => (await boot(who)).chats.find((chat) => chat.id === id);
async function person(name) {
  const email = `${name}@test.app`;
  const { status, body } = await call({ email }, "POST", "/login", { name, email });
  assert.equal(status, 200, JSON.stringify(body));
  return { id: body.user.id, name, email };
}
const write = async (from, to, body = "hello") => {
  const { status, body: answer } = await call(from, "POST", "/messages", { senderId: from.id, recipientId: to, body, kind: "text" });
  assert.equal(status, 201, JSON.stringify(answer));
  return answer.id;
};
const group = async (owner, name, ...members) => {
  const { status, body } = await call(owner, "POST", "/groups", { userId: owner.id, name, memberIds: members.map((member) => member.id) });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
};
const presence = async (who) => (await call(who, "GET", `/presence?userId=${who.id}`)).body.people;

/** A live connection, and a way to wait for one event on it. */
async function live(who) {
  const socket = io(world.base.replace(/\/api$/, ""), { query: { userId: who.id }, auth: { accessToken: tokenFor(who.email) }, transports: ["websocket"] });
  await new Promise((resolve, reject) => { socket.on("connect", resolve); socket.on("connect_error", reject); });
  return Object.assign(socket, { next: (name, fits = () => true) => new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`${name} did not come`)), 3000);
    socket.on(name, (event) => { if (fits(event)) { clearTimeout(late); resolve(event); } });
  }) });
}
/** A statement run on the server's database from outside, SQLite file or Postgres alike; `?` marks each value. */
async function sql(statement, ...values) {
  if (!process.env.INCHAT_TEST_DATABASE_URL) {
    const db = new DatabaseSync(join(world.folder, "db.sqlite"));
    db.exec("PRAGMA busy_timeout = 5000");
    try { return db.prepare(statement).all(...values); } finally { db.close(); }
  }
  const db = new pg.Client({ connectionString: process.env.INCHAT_TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query(`SET search_path TO "${process.env.INCHAT_DB_SCHEMA ?? "inchat"}"`);
    let place = 0;
    return (await db.query(statement.replace(/\?/g, () => `$${++place}`), values)).rows;
  } finally {
    await db.end();
  }
}
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const upload = async (who, name) => (await call(who, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": who.id, "X-File-Name": name })).body.media.id;

before(async () => {
  // A hosted server's own clock is in UTC.
  world = await startWorld({ port: 5300 + (process.pid % 90), env: { INCHAT_E2EE: "", INCHAT_MEDIA: "disk", TZ: "UTC", ...(process.env.INCHAT_TEST_DATABASE_URL && { NODE_OPTIONS: `--import=${quickMinutes}` }) } });
  [anil, bhavya] = [await person("anil"), await person("bhavya")];
  await world.connect(anil, bhavya);
});
after(() => world?.stop());

test("a message's time is written in India's time, whatever zone the server is in", async () => {
  await write(anil, bhavya.id);
  const message = (await chatOf(bhavya, anil.id)).messages.at(-1);
  assert.equal(message.time, new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(message.createdAt)));
});

test("reading marks only what was shown, never moves back, and still marks all for older clients", async () => {
  const read = (upTo) => call(bhavya, "POST", `/chats/${anil.id}/read`, { userId: bhavya.id, upTo });
  await read();
  const first = await write(anil, bhavya.id, "shown");
  const second = await write(anil, bhavya.id, "not shown yet");
  assert.equal((await read(first)).body.lastReadMessageId, first);
  assert.equal((await chatOf(bhavya, anil.id)).unread, 1);
  await read(second);
  await read(first);
  assert.equal((await chatOf(bhavya, anil.id)).unread, 0, "an older screen does not bring it back");
  await write(anil, bhavya.id, "one more");
  assert.equal((await read()).status, 200);
  assert.equal((await chatOf(bhavya, anil.id)).unread, 0);
  assert.equal((await read("12")).status, 400);
});

test("messages that ran out of time take their files with them, and open chats drop them", async () => {
  const mediaId = await upload(anil, "gone.png");
  assert.equal((await call(anil, "PUT", `/chats/${bhavya.id}/disappearing`, { userId: anil.id, seconds: 86_400 })).status, 200);
  const sent = await call(anil, "POST", "/messages", { senderId: anil.id, recipientId: bhavya.id, body: "", kind: "media", payload: { mediaIds: [mediaId] } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const id = Number(sent.body.id);
  // The page removes it by its own clock too, so the chat says since when the timer runs.
  const timed = await chatOf(anil, bhavya.id);
  assert.equal(timed.disappearSeconds, 86_400);
  assert.ok(Date.parse(timed.disappearSince) <= Date.parse(timed.messages.find((message) => message.id === id).createdAt));
  assert.equal((await call(anil, "GET", `/media/${mediaId}?userId=${anil.id}`)).status, 200);
  const socket = local.skip ? null : await live(bhavya);
  try {
    const dropped = socket?.next("data:changed", (event) => event.type === "message" && event.messageId === id && !event.senderId);
    // Two days pass.
    const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
    await sql("UPDATE chat_flags SET disappear_since = ? WHERE disappear_since IS NOT NULL", daysAgo(3));
    await sql("UPDATE messages SET created_at = ? WHERE id = ?", daysAgo(2), id);
    assert.ok(!(await chatOf(anil, bhavya.id)).messages.some((message) => message.id === id));
    await dropped;
  } finally {
    socket?.close();
  }
  assert.equal((await call(anil, "GET", `/media/${mediaId}?userId=${anil.id}`)).status, 404);
});

test("the storage numbers are one's own, never the whole server's", async () => {
  await upload(bhavya, "mine.png");
  const zoya = await person("zoya");
  const storage = (await call(zoya, "GET", "/storage")).body;
  assert.equal(storage.mediaFiles, 0);
  assert.equal(storage.mediaBytes, 0);
  assert.equal(storage.messages, 0);
  assert.equal(storage.users, undefined);
  assert.equal(storage.databaseBytes, undefined);
  const theirs = (await call(bhavya, "GET", "/storage")).body;
  assert.ok(theirs.mediaFiles >= 1 && theirs.messages >= 1, JSON.stringify(theirs));
  assert.equal((await boot(zoya)).storage.mediaFiles, 0);
});

test("presence is given only to people who share a chat", async () => {
  const [nina, omar] = [await person("nina"), await person("omar")];
  assert.deepEqual(await presence(nina), []);
  const listed = (await boot(nina)).directory.find((one) => one.id === anil.id);
  assert.equal(listed.online, false);
  assert.equal(listed.lastSeenAt, null);
  await world.connect(anil, nina);
  await world.connect(anil, omar);
  assert.deepEqual((await presence(nina)).map((one) => one.id), [anil.id]);
  await group(anil, "Both of us", nina, omar);
  assert.deepEqual((await presence(nina)).map((one) => one.id).sort(), [anil.id, omar.id].sort(), "a group is a shared chat");
});

test("who comes and goes is told only to people who share a chat", local, async () => {
  const sami = await person("sami");
  const [near, far] = [await live(bhavya), await live(sami)];
  let heard = 0;
  far.on("presence:changed", () => { heard += 1; });
  try {
    const came = near.next("presence:changed");
    const socket = await live(anil);
    await came;
    const went = near.next("presence:changed");
    socket.close();
    await went;
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(heard, 0);
  } finally {
    near.close();
    far.close();
  }
});

test("a new photo, name or privacy rule is news only to people who share a chat", local, async () => {
  const tara = await person("tara");
  const [near, far] = [await live(bhavya), await live(tara)];
  const heard = [];
  far.on("data:changed", (event) => { if (["profile", "privacy", "user"].includes(event.type)) heard.push(event.type); });
  try {
    for (const [type, path, body] of [["profile", "/profile", { bio: "new words" }], ["privacy", "/settings", { privacy: { who: { lastSeen: { to: "everyone", always: [], never: [] } } } }]]) {
      const told = near.next("data:changed", (event) => event.type === type);
      assert.equal((await call(anil, "PUT", path, { userId: anil.id, ...body })).status, 200);
      await told;
    }
    await person("newcomer");
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.deepEqual(heard, []);
  } finally {
    near.close();
    far.close();
  }
});

test("files are found by index, and each index of the messages has a name of its own", local, () => {
  // A copy is read: a lock on the server's own file would stop a write it is making just then.
  copyFileSync(join(world.folder, "db.sqlite"), join(world.folder, "copy.sqlite"));
  const db = new DatabaseSync(join(world.folder, "copy.sqlite"));
  const columns = (index) => db.prepare(`PRAGMA index_info(${index})`).all().map((column) => column.name).join();
  assert.equal(columns("posts_media_idx"), "media_id");
  assert.equal(columns("stories_media_idx"), "media_id");
  assert.equal(columns("messages_pair_idx"), "sender_id,recipient_id,created_at");
  assert.equal(columns("messages_sender_recipient_id_idx"), "sender_id,recipient_id,id");
  db.close();
});

test("deleting an account asks for a fresh sign-in, or for the password as proof", async () => {
  const ravi = await person("ravi");
  const [head, body, tail] = tokenFor(ravi.email).split(".");
  const claims = JSON.parse(Buffer.from(body, "base64url"));
  const old = [head, Buffer.from(JSON.stringify({ ...claims, amr: [{ method: "password", timestamp: claims.iat - 3600 }] })).toString("base64url"), tail].join(".");
  const remove = (proof) => call(ravi, "DELETE", "/account", { userId: ravi.id, confirmationEmail: ravi.email, proof }, { Authorization: `Bearer ${old}` });
  const refused = await remove();
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "confirm_identity");
  assert.equal((await remove(old)).status, 403, "an old sign-in proves nothing");
  assert.equal((await remove(tokenFor(ravi.email, "again"))).status, 200);
});

test("a hosted server that keeps running tidies what has run out without being asked", hosted, async () => {
  assert.equal((await call(anil, "POST", "/notes", { userId: anil.id, body: "soon gone" })).status, 201);
  await sql("UPDATE notes SET expires_at = ?", new Date(Date.now() - 1000).toISOString());
  for (let tries = 0; (await sql("SELECT 1 FROM notes")).length; tries += 1) {
    assert.ok(tries < 50, "the note is still there");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
});

test("copies of the server share the counts for signing in and deleting accounts", () => {
  const database = new DatabaseSync(":memory:");
  let at = 1_000_000;
  const copies = [createLimits({ database, now: () => at }), createLimits({ database, now: () => at })];
  const ask = (copy) => {
    let status = 200;
    const response = { setHeader() {}, status(code) { status = code; return { json() {} }; } };
    copies[copy]({ method: "DELETE", path: "/account", authenticatedLocalUserId: "someone", headers: {} }, response, () => undefined);
    return status;
  };
  for (let number = 0; number < 10; number += 1) assert.equal(ask(number % 2), 200);
  assert.deepEqual([ask(0), ask(1)], [429, 429]);
  at += 61 * 60_000;
  assert.equal(ask(1), 200);
  database.close();
});

test("files named after their content are kept for a year, the page and its worker never", async () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
  const rules = JSON.parse(read("vercel.json")).headers;
  const header = (source, key) => rules.find((rule) => rule.source === source).headers.find((item) => item.key === key)?.value;
  const year = "public, max-age=31536000, immutable";
  assert.equal(header("/(app|assets)/(.*)", "Cache-Control"), year);
  assert.equal(header("/service-worker.js", "Cache-Control"), "no-cache");
  assert.equal(header("/(.*)", "Strict-Transport-Security"), "max-age=63072000; includeSubDomains");
  assert.match(read("Caddyfile"), /Strict-Transport-Security "max-age=63072000; includeSubDomains"\s+X-Content-Type-Options nosniff/);
  // The server itself, where there is a build for it to serve.
  const built = fileURLToPath(new URL("../dist/app", import.meta.url));
  if (!existsSync(built)) return;
  const kept = async (path) => (await fetch(`${world.base.replace(/\/api$/, "")}${path}`)).headers.get("cache-control");
  assert.equal(await kept(`/app/${readdirSync(built).find((name) => name.endsWith(".js"))}`), year);
  for (const path of ["/", "/index.html", "/some/page", "/service-worker.js"]) assert.equal(await kept(path), "no-cache", path);
});

test("AWS is asked to encrypt stored files, and a browser sends the header only where the bucket's rule allows it", async () => {
  const sent = [];
  let allows = false;
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    sent.push(request);
    if (request.method === "OPTIONS") return new Response(null, { status: allows ? 200 : 403 });
    return new Response(request.method === "POST" ? "<UploadId>one</UploadId>" : "");
  };
  try {
    const store = await createS3Store({ bucket: "files", region: "ap-south-1", accessKeyId: "key", secretAccessKey: "secret", keepAlive: (work) => work });
    await store.put("a.png", Buffer.from("x"), "image/png");
    await store.copy("a.png", "b.png", "image/png");
    await store.startMultipart("c.mp4", "video/mp4");
    assert.deepEqual(sent.map((request) => request.headers.get("x-amz-server-side-encryption")), ["AES256", "AES256", "AES256"]);
    const link = (origin) => store.signUpload({ get: () => origin }, { pathname: "media/d.mp4", contentType: "video/mp4", size: 5 }, () => ({ allowedContentTypes: ["video/mp4"], maximumSizeInBytes: 10 }));
    assert.deepEqual((await link("https://old-rule.example")).headers, { "Content-Type": "video/mp4" });
    allows = true;
    const made = await link("https://new-rule.example");
    assert.deepEqual(made.headers, { "Content-Type": "video/mp4", "x-amz-server-side-encryption": "AES256" });
    assert.match(new URL(made.url).searchParams.get("X-Amz-SignedHeaders"), /x-amz-server-side-encryption/);
  } finally {
    globalThis.fetch = real;
  }
});

test("a call the other one turns down is declined, one their phone turns away is missed", local, async () => {
  const [caller, callee] = [await live(anil), await live(bhavya)];
  try {
    const ring = async (answer) => {
      const started = await new Promise((resolve) => caller.emit("call:start", { recipientId: bhavya.id, kind: "voice" }, resolve));
      assert.ok(started.callId, JSON.stringify(started));
      const ended = caller.next("call:ended", (event) => event.callId === started.callId);
      callee.emit("call:decline", { callId: started.callId, ...answer });
      return (await ended).status;
    };
    assert.equal(await ring({}), "declined");
    assert.equal(await ring({ missed: true }), "missed");
  } finally {
    caller.close();
    callee.close();
  }
});

test("without a connection a part of the app comes from the browser's own copy", async () => {
  const handlers = {}, asked = [];
  const context = {
    self: { addEventListener: (name, handler) => { handlers[name] = handler; }, location: { origin: "https://inchat.test" } },
    caches: { match: async () => undefined, open: async () => ({ put: async () => undefined }) },
    fetch: async (request) => {
      asked.push(request.cache);
      if (request.cache !== "force-cache") throw new TypeError("offline");
      return new Response("kept", { headers: { "content-type": "text/javascript" } });
    },
    URL, Request, Response,
  };
  runInNewContext(readFileSync(new URL("../public/service-worker.js", import.meta.url), "utf8"), context);
  let answer;
  handlers.fetch({ request: new Request("https://inchat.test/app/Chats-abc.js"), respondWith: (promise) => { answer = promise; } });
  assert.equal(await (await answer).text(), "kept");
  assert.deepEqual(asked, ["no-cache", "force-cache"]);
});

test("a picture keeps its size, in the chat and when it is forwarded", async () => {
  const send = async (headers) => (await call(anil, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": anil.id, "X-File-Name": "wide.png", ...headers })).body.media;
  const sized = await send({ "X-Media-Width": "640", "X-Media-Height": "480" });
  assert.deepEqual([sized.width, sized.height], [640, 480]);
  const odd = await send({ "X-Media-Width": "-5", "X-Media-Height": "tall" });
  assert.deepEqual([odd.width, odd.height], [undefined, undefined]);
  const sent = await call(anil, "POST", "/messages", { senderId: anil.id, recipientId: bhavya.id, body: "", kind: "media", payload: { mediaIds: [sized.id] } });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const sizeIn = async (who, peer, id) => (await chatOf(who, peer)).messages.find((message) => message.id === id).payload.files.map((file) => [file.width, file.height]);
  assert.deepEqual(await sizeIn(bhavya, anil.id, sent.body.id), [[640, 480]]);
  const passed = await call(bhavya, "POST", `/messages/${sent.body.id}/forward`, { userId: bhavya.id, recipientId: anil.id });
  assert.ok(passed.status < 300, JSON.stringify(passed.body));
  const last = (await chatOf(anil, bhavya.id)).messages.at(-1);
  assert.notEqual(last.payload.files[0].id, sized.id);
  assert.deepEqual([last.payload.files[0].width, last.payload.files[0].height], [640, 480]);
});

test("a message is delivered once the other one's device has it, before it is read", async () => {
  const id = await write(anil, bhavya.id, "on its way");
  assert.ok((await chatOf(anil, bhavya.id)).peerDeliveredMessageId < id);
  const socket = local.skip ? null : await live(anil);
  try {
    const told = socket?.next("data:changed", (event) => event.type === "delivered");
    await boot(bhavya);
    if (told) assert.equal((await told).contactId, bhavya.id);
  } finally {
    socket?.close();
  }
  const seen = await chatOf(anil, bhavya.id);
  assert.equal(seen.peerDeliveredMessageId, id);
  assert.ok(seen.peerLastReadMessageId < id);
});

test("one account can sign in only so often", async () => {
  const lim = await person("lim");
  for (let number = 1; number < 60; number += 1) await person("lim");
  const { status } = await call(lim, "POST", "/login", { name: lim.name, email: lim.email });
  assert.equal(status, 429);
});
