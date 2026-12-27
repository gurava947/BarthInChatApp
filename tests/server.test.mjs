// The real server on an empty database: sign-in, who can read a chat, deleting, the light refresh and the video copies.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { runInNewContext } from "node:vm";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { pick, wanted } from "../server/renditions.mjs";
import { startAuth, tokenFor } from "./helpers/auth.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = 3400 + (process.pid % 400);
const base = `http://127.0.0.1:${port}/api`;
const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
// TEST_DATABASE_URL=postgres://… npm test runs the same tests the way the hosted server runs: on Postgres.
const onPostgres = process.env.TEST_DATABASE_URL ? { INCHAT_HOSTED: "1", DATABASE_URL: process.env.TEST_DATABASE_URL, INCHAT_DB_SCHEMA: `test_${process.pid}`, INCHAT_MEDIA: "disk", INCHAT_REALTIME_SECRET: "only-for-tests" } : {};
let folder, auth, server, pushService, log = "";
/** What reached the stand-in for the browsers' push service. */
const pushed = [];

async function call(who, method, path, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const response = await fetch(`${base}${path}`, { method, headers: { ...(who && { Authorization: `Bearer ${tokenFor(who.email)}` }), ...(!raw && body && { "Content-Type": "application/json" }), ...headers }, body: raw ? body : body && JSON.stringify(body) });
  const type = response.headers.get("content-type") ?? "";
  return { status: response.status, headers: response.headers, body: type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer()) };
}
async function person(name) {
  const email = `${name}@test.app`;
  const { status, body } = await call({ email }, "POST", "/login", { name, email });
  assert.equal(status, 200, JSON.stringify(body));
  return { ...body.user, email };
}
let anil, bhavya, chandu;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "inchat-test-"));
  auth = await startAuth();
  pushService = createServer((request, response) => {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => { pushed.push({ headers: request.headers, body: Buffer.concat(parts) }); response.writeHead(201).end(); });
  });
  await new Promise((resolve) => pushService.listen(0, "127.0.0.1", resolve));
  server = spawn(process.execPath, ["server.mjs"], { cwd: root, env: { ...process.env, SUPABASE_URL: auth.url, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test", INCHAT_PORT: String(port), HOST: "127.0.0.1", INCHAT_DB_PATH: join(folder, "db.sqlite"), INCHAT_UPLOAD_DIR: join(folder, "uploads"), INCHAT_PUSH_TEST_ORIGIN: `http://127.0.0.1:${pushService.address().port}`, INCHAT_HOSTED: "", DATABASE_URL: "", VERCEL: "", ...onPostgres } });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (part) => { log += part; });
  for (let tries = 0; ; tries += 1) {
    if (await fetch(`${base}/health`).then((answer) => answer.ok, () => false)) break;
    assert.ok(tries < 60, `The server did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  [anil, bhavya, chandu] = [await person("anil"), await person("bhavya"), await person("chandu")];
  const asked = await call(anil, "POST", "/connection-requests", { senderId: anil.id, recipientId: bhavya.id });
  assert.equal(asked.status, 201);
  const accepted = await call(bhavya, "POST", `/connection-requests/${asked.body.id}/accept`, { userId: bhavya.id });
  assert.ok(accepted.status < 300, JSON.stringify(accepted.body));
});
after(async () => { server?.kill(); auth?.close(); pushService?.close(); await rm(folder, { recursive: true, force: true }); });

const chatOf = async (who, other, extra = "") => (await call(who, "GET", `/bootstrap?userId=${who.id}${extra}`)).body.chats.find((chat) => chat.id === other.id);
const say = async (from, to, body) => { const { status, body: answer } = await call(from, "POST", "/messages", { senderId: from.id, recipientId: to.id, body, kind: "text" }); assert.equal(status, 201, JSON.stringify(answer)); return Number(answer.id); };

test("nothing is shown without a sign-in, or to someone else", async () => {
  assert.equal((await call(null, "GET", `/bootstrap?userId=${anil.id}`)).status, 401);
  assert.equal((await call(chandu, "GET", `/bootstrap?userId=${anil.id}`)).status, 403);
  const id = await say(anil, bhavya, "only for Bhavya");
  assert.ok((await chatOf(bhavya, anil)).messages.some((message) => message.id === id));
  assert.equal(await chatOf(chandu, anil), undefined);
  assert.ok((await call(chandu, "POST", "/messages", { senderId: chandu.id, recipientId: anil.id, body: "hi", kind: "text" })).status >= 400, "strangers cannot write");
});

test("a light refresh brings the last messages only, and says that there are more", async () => {
  for (let count = 1; count <= 24; count += 1) await say(anil, bhavya, `message ${count}`);
  const whole = await chatOf(anil, bhavya);
  const light = await chatOf(anil, bhavya, "&scope=core&recent=10");
  assert.equal(light.messages.length, 10);
  assert.equal(light.hasMoreMessages, true);
  assert.deepEqual(light.messages, whole.messages.slice(-10));
  assert.equal(whole.hasMoreMessages, false);
  assert.equal((await chatOf(bhavya, anil, "&scope=core&recent=10")).unread, (await chatOf(bhavya, anil)).unread, "the unread count does not depend on it");
  assert.equal((await chatOf(anil, bhavya, "&recent=99999;drop")).messages.length, whole.messages.length);
});

test("a deleted message is gone for both, and only its sender can delete it", async () => {
  const id = await say(anil, bhavya, "a mistake");
  assert.equal((await call(bhavya, "DELETE", `/messages/${id}?userId=${bhavya.id}`)).status, 404);
  assert.equal((await call(anil, "DELETE", `/messages/${id}?userId=${anil.id}`)).status, 200);
  for (const [who, other] of [[anil, bhavya], [bhavya, anil]]) assert.ok(!(await chatOf(who, other)).messages.some((message) => message.id === id));
  assert.equal((await call(anil, "DELETE", `/messages/${id}?userId=${anil.id}`)).status, 404, "a second time there is nothing to delete");
});

test("which copies of a video are worth making", () => {
  assert.deepEqual(wanted({ short: 1080, kbps: 12_000, codec: "h264" }).map((copy) => copy.height), [240, 480, 720]);
  assert.deepEqual(wanted({ short: 720, kbps: 2_500, codec: "h264" }).map((copy) => copy.height), [240, 480]);
  assert.deepEqual(wanted({ short: 720, kbps: 2_500, codec: "hevc" }).map((copy) => copy.height), [240, 480, 720]);
  assert.deepEqual(wanted({ short: 360, kbps: 280, codec: "h264" }).map((copy) => copy.height), []);
  const sizes = [{ height: 0, bytes: 9 }, { height: 240, bytes: 100 }, { height: 480, bytes: 300 }];
  assert.equal(pick(sizes, 480, 1000).height, 480);
  assert.equal(pick(sizes, 720, 1000), null, "a fast line gets the original when that is 720p already");
  assert.equal(pick(sizes, 480, 200), null, "never a copy heavier than the original");
  assert.equal(pick(sizes, 100, 1000), null);
});

test("a reel gets lighter copies and a picture, for those who may see it, and loses them with the reel", { skip: !hasFfmpeg && "ffmpeg is not here", timeout: 90_000 }, async () => {
  const file = join(folder, "reel.mp4");
  spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=3", "-f", "lavfi", "-i", "sine=duration=3", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "4M", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
  const bytes = await readFile(file);
  const { body: { media } } = await call(anil, "POST", "/media", bytes, { "Content-Type": "video/mp4", "X-User-Id": anil.id, "X-File-Name": "reel.mp4" });
  const { body: { post } } = await call(anil, "POST", "/feed", { userId: anil.id, kind: "reel", caption: "My reel", mediaId: media.id });
  const get = (who, h) => call(who, "GET", `/media/${media.id}?userId=${who.id}${h === undefined ? "" : `&h=${h}`}`);
  assert.equal((await get(anil, 0)).status, 404, "no picture yet");
  const early = await get(bhavya, 240);
  assert.equal(early.body.length, bytes.length, "until there is a copy the original is sent");
  assert.match(early.headers.get("cache-control"), /max-age=300$/);
  for (let tries = 0; (await get(anil, 0)).status !== 200; tries += 1) { assert.ok(tries < 120, `No copies were made:\n${log}`); await new Promise((resolve) => setTimeout(resolve, 500)); }
  const still = await get(bhavya, 0);
  assert.equal(still.headers.get("content-type"), "image/jpeg");
  assert.equal(still.body.readUInt16BE(0), 0xffd8);
  // The answer "no copies" may be remembered for up to a minute; making them forgets it.
  const [small, middle, large] = [await get(bhavya, 240), await get(bhavya, 480), await get(bhavya, undefined)];
  assert.ok(small.body.length < middle.body.length && middle.body.length < large.body.length, `${small.body.length} ${middle.body.length} ${large.body.length}`);
  assert.equal(small.headers.get("content-type"), "video/mp4");
  assert.equal(large.body.length, bytes.length);
  const feed = (await call(bhavya, "GET", `/bootstrap?userId=${bhavya.id}`)).body.feed;
  assert.deepEqual(feed.find((item) => item.id === post.id).media.copies.slice(0, 2), [0, 240]);
  assert.ok(readdirSync(join(folder, "uploads")).length >= 4);
  assert.equal((await call(anil, "DELETE", `/feed/${post.id}?userId=${anil.id}`)).status, 200);
  assert.equal((await get(anil, 240)).status, 404);
  assert.deepEqual(readdirSync(join(folder, "uploads")), [], "no copy is left behind");
});

test("older posts come in pages, one post may hold several photos, and people who are named hear of it", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000 1f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082".replace(/\s/g, ""), "hex");
  const send = async (who) => (await call(who, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": who.id, "X-File-Name": "a.png" })).body.media.id;
  for (let number = 0; number < 145; number += 1) assert.equal((await call(anil, "POST", "/feed", { userId: anil.id, kind: "post", caption: `Post ${number}` })).status, 201);
  const start = (await call(bhavya, "GET", `/bootstrap?userId=${bhavya.id}`)).body;
  assert.equal(start.feed.length, 100);
  const page = (await call(bhavya, "GET", `/feed?${new URLSearchParams({ userId: bhavya.id, ...start.feedNext })}`)).body;
  assert.equal(page.posts.length, 40);
  const last = (await call(bhavya, "GET", `/feed?${new URLSearchParams({ userId: bhavya.id, ...page.next })}`)).body;
  assert.equal(last.next, null);
  const captions = [...start.feed, ...page.posts, ...last.posts].map((post) => post.caption).filter((text) => text.startsWith("Post "));
  assert.deepEqual(captions, Array.from({ length: 145 }, (_, index) => `Post ${144 - index}`), "each post once, newest first, none missing");
  const one = (await call(bhavya, "GET", `/feed?userId=${bhavya.id}&postId=${last.posts[0].id}`)).body.posts;
  assert.equal(one[0].id, last.posts[0].id);

  const mediaIds = [await send(anil), await send(anil), await send(anil)];
  assert.equal((await call(bhavya, "POST", "/feed", { userId: bhavya.id, kind: "post", caption: "", mediaIds })).status, 404, "someone else's photos");
  assert.equal((await call(anil, "POST", "/feed", { userId: anil.id, kind: "post", caption: "", mediaIds: Array(11).fill(mediaIds[0]) })).status, 400);
  const name = start.user.username;
  const { body: { post } } = await call(anil, "POST", "/feed", { userId: anil.id, kind: "post", caption: `Trip with @${name}. And @nobody_here`, mediaIds });
  assert.deepEqual(post.gallery.map((file) => file.id), mediaIds);
  const seen = (await call(bhavya, "GET", `/bootstrap?userId=${bhavya.id}`)).body.feed[0];
  assert.deepEqual(seen.gallery.map((file) => file.id), mediaIds);
  assert.equal((await call(bhavya, "GET", `/media/${mediaIds[2]}?userId=${bhavya.id}`)).status, 200, "the third photo can be seen by those who see the post");
  assert.equal((await call(anil, "DELETE", `/media/${mediaIds[2]}?userId=${anil.id}`)).status, 409, "and cannot be taken out from under it");
  const notices = async (who) => (await call(who, "GET", "/notifications")).body.items.filter((item) => item.type === "mention");
  assert.deepEqual((await notices(bhavya)).map((item) => item.postId), [post.id]);
  assert.equal((await notices(anil)).length, 0);
  assert.equal((await call(bhavya, "POST", `/feed/${post.id}/comments`, { userId: bhavya.id, body: `nice @${name}` })).status, 201);
  assert.equal((await notices(bhavya)).length, 1, "naming oneself is not news");

  const files = readdirSync(join(folder, "uploads")).length;
  assert.equal((await call(anil, "DELETE", `/feed/${post.id}?userId=${anil.id}`)).status, 200);
  assert.equal(readdirSync(join(folder, "uploads")).length, files - 3, "all three photos go with the post");
  assert.equal((await notices(bhavya)).length, 0);
});

test("a scheduled message waits, can be moved or deleted, and goes out once at its time", async () => {
  const soon = (ms) => new Date(Date.now() + ms).toISOString();
  const plan = (who, to, body, sendAt) => call(who, "POST", "/scheduled", { userId: who.id, recipientId: to.id, body, sendAt });
  const waiting = async (who) => (await call(who, "GET", "/scheduled")).body.items;
  const texts = async () => (await chatOf(bhavya, anil)).messages.map((message) => message.text);

  assert.equal((await plan(anil, bhavya, "too late", soon(-1000))).status, 400);
  assert.equal((await plan(anil, bhavya, "far off", soon(400 * 86_400_000))).status, 400);
  assert.equal((await plan(anil, bhavya, "  ", soon(60_000))).status, 400);
  assert.equal((await plan(chandu, anil, "stranger", soon(60_000))).status, 403);

  const later = await plan(anil, bhavya, "good night", soon(3_600_000));
  assert.equal(later.status, 201, JSON.stringify(later.body));
  const gone = await plan(anil, bhavya, "never sent", soon(3_600_000));
  assert.deepEqual((await waiting(anil)).map((item) => item.text).sort(), ["good night", "never sent"]);
  assert.deepEqual(await waiting(bhavya), [], "the other person does not see what waits");
  assert.equal((await call(bhavya, "DELETE", `/scheduled/${later.body.id}`)).status, 404, "nor can they touch it");
  assert.equal((await call(anil, "DELETE", `/scheduled/${gone.body.id}`)).status, 200);
  assert.ok(!(await texts()).includes("good night"));

  assert.equal((await call(anil, "PATCH", `/scheduled/${later.body.id}`, { sendAt: soon(600) })).status, 200);
  for (let tries = 0; !(await texts()).includes("good night"); tries += 1) {
    assert.ok(tries < 60, `It never went out:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.deepEqual(await waiting(anil), []);
  await new Promise((resolve) => setTimeout(resolve, 2300));
  assert.equal((await texts()).filter((text) => text === "good night").length, 1);

  const now = await plan(anil, bhavya, "send this now", soon(3_600_000));
  assert.equal((await call(anil, "POST", `/scheduled/${now.body.id}/send`)).status, 200);
  assert.ok((await texts()).includes("send this now"));
  assert.equal((await call(anil, "POST", `/scheduled/${now.body.id}/send`)).status, 404);
});

test("a view-once photo opens one time, for the other person only", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const upload = async () => (await call(anil, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": anil.id, "X-File-Name": "secret.png" })).body.media.id;
  const send = (mediaIds) => call(anil, "POST", "/messages", { senderId: anil.id, recipientId: bhavya.id, body: "our secret", kind: "media", payload: { mediaIds, once: true } });
  assert.equal((await send([await upload(), await upload()])).status, 400, "one photo at a time");

  const mediaId = await upload();
  const sent = await send([mediaId]);
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const seenBy = async (who, other) => (await chatOf(who, other)).messages.find((message) => message.id === Number(sent.body.id));
  const theirs = await seenBy(bhavya, anil);
  assert.deepEqual(theirs.payload, { kind: "media", files: [], once: { opened: false } });
  assert.ok(!JSON.stringify((await call(bhavya, "GET", `/bootstrap?userId=${bhavya.id}`)).body).match(new RegExp(`${mediaId}|our secret`)), "neither the file nor the caption is given away");
  assert.equal((await call(bhavya, "GET", `/media/${mediaId}?userId=${bhavya.id}`)).status, 403);
  assert.equal((await call(anil, "GET", `/media/${mediaId}?userId=${anil.id}`)).status, 403);
  assert.ok((await call(bhavya, "POST", `/messages/${sent.body.id}/forward`, { userId: bhavya.id, recipientId: anil.id })).status >= 400);

  assert.equal((await call(anil, "POST", `/messages/${sent.body.id}/open`)).status, 404, "not for the sender");
  assert.equal((await call(chandu, "POST", `/messages/${sent.body.id}/open`)).status, 404, "not for others");
  const opened = await Promise.all([1, 2, 3].map(() => call(bhavya, "POST", `/messages/${sent.body.id}/open`)));
  assert.deepEqual(opened.map((answer) => answer.status).sort(), [200, 410, 410]);
  const { url, caption } = opened.find((answer) => answer.status === 200).body;
  assert.equal(caption, "our secret");
  const photo = await call(bhavya, "GET", url.replace("/api", ""));
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get("cache-control"), /no-store/);
  assert.equal((await call(anil, "GET", url.replace("/api", "").replace(encodeURIComponent(bhavya.id), encodeURIComponent(anil.id)))).status, 403);
  assert.equal((await seenBy(bhavya, anil)).payload.once.opened, true);
  assert.equal((await seenBy(anil, bhavya)).payload.once.opened, true);
});

/** Reads a push the way the browser it was meant for does (RFC 8291). */
function opened(body, browser, secret) {
  const serverKey = body.subarray(21, 21 + body[20]);
  const shared = Buffer.from(hkdfSync("sha256", browser.computeSecret(serverKey), secret, Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), serverKey]), 32));
  const part = (info, size) => Buffer.from(hkdfSync("sha256", shared, body.subarray(0, 16), info, size));
  const cipher = createDecipheriv("aes-128-gcm", part("Content-Encoding: aes128gcm\0", 16), part("Content-Encoding: nonce\0", 12));
  const sealed = body.subarray(21 + body[20]);
  cipher.setAuthTag(sealed.subarray(-16));
  const text = Buffer.concat([cipher.update(sealed.subarray(0, -16)), cipher.final()]);
  return JSON.parse(text.subarray(0, text.lastIndexOf(2)).toString());
}
/** What the real service worker shows for a push, with INChat closed or in use. */
async function shownFor(note, inUse = false, url = "https://inchat.test/") {
  const handlers = {}, shown = [];
  const self = {
    addEventListener: (name, handler) => { handlers[name] = handler; },
    clients: { matchAll: async () => inUse ? [{ url, focused: true, visibilityState: "visible" }] : [] },
    registration: { getNotifications: async () => [], showNotification: async (title, options) => { shown.push({ title, ...options }); } },
  };
  runInNewContext(await readFile(join(root, "public/service-worker.js"), "utf8"), { self, URL, caches: { open: async () => ({ match: async () => undefined }) } });
  let work;
  handlers.push({ data: { json: () => note }, waitUntil: (promise) => { work = promise; } });
  await work;
  return shown;
}

test("a message rings on the other person's phone while INChat is closed", async () => {
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const secret = randomBytes(16);
  const subscription = { endpoint: `http://127.0.0.1:${pushService.address().port}/bhavya`, keys: { p256dh: browser.getPublicKey("base64url"), auth: secret.toString("base64url") } };
  const subscribed = await call(bhavya, "POST", "/push/subscribe", { userId: bhavya.id, subscription, timeZone: "Asia/Kolkata" });
  assert.ok(subscribed.status < 300, JSON.stringify(subscribed.body));
  const next = async () => { for (let tries = 0; !pushed.length && tries < 50; tries += 1) await new Promise((resolve) => setTimeout(resolve, 50)); assert.equal(pushed.length, 1); const { headers, body } = pushed.pop(); assert.equal(headers.urgency, "high"); return opened(body, browser, secret); };

  await say(anil, bhavya, "are you there?");
  const note = await next();
  assert.deepEqual([note.title, note.body, note.kind, note.silent], ["anil", "New message", "messages", undefined]);
  const [shown] = await shownFor(note);
  assert.deepEqual([shown.title, shown.body, shown.silent, shown.renotify], ["anil", "New message", false, true]);
  assert.ok(!JSON.stringify(note).includes("are you there"), "a push never carries the words of a message");
  assert.equal(shown.actions.map(({ action, title }) => `${action} ${title}`).join(), "reply Reply");
  assert.equal(shown.data.url, `/?chat=${encodeURIComponent(anil.id)}`);
  assert.equal((await shownFor(note, true)).length, 0, "INChat itself makes the sound while it is in use");
  assert.equal((await shownFor(note, true, "https://inchat.test/get/")).length, 1, "the download page is not INChat");

  assert.ok((await call(bhavya, "PUT", "/prefs", { userId: bhavya.id, prefs: { messageSound: false } })).status < 300);
  await say(anil, bhavya, "quietly");
  const [quiet] = await shownFor(await next());
  assert.deepEqual([quiet.silent, quiet.vibrate], [true, undefined], "a silent notice that asks to vibrate is refused by browsers");
  assert.equal(quiet.tag, `chat-${anil.id}~quiet`, "the Android app shows it in the channel without sound");

  const mute = async (pausedUntil) => assert.ok((await call(bhavya, "PUT", "/prefs", { userId: bhavya.id, prefs: { messageSound: true, notifications: { paused: true, pausedUntil } } })).status < 300);
  for (const until of ["", new Date(Date.now() + 3_600_000).toISOString()]) {
    await mute(until);
    await say(anil, bhavya, "nobody hears this");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(pushed.length, 0, "everything is muted");
  }
  await mute(new Date(Date.now() - 1000).toISOString());
  await say(anil, bhavya, "awake again");
  assert.equal((await next()).body, "New message", "the mute ended by itself");

  await say(bhavya, anil, "my own message");
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(pushed.length, 0, "nobody is told about their own message");
});

/** Taps a notification in the real service worker. `inApp`: ids of the pages that said they are inside the installed app. */
async function tapped(pages, inApp = []) {
  const handlers = {}, kept = new Map(), done = [];
  const all = pages.map(([id, path]) => ({ id, url: `https://inchat.test${path}`, focused: false, postMessage: ({ url }) => done.push(`${id} shows ${url}`), focus: async () => undefined }));
  const self = { addEventListener: (name, handler) => { handlers[name] = handler; }, clients: { matchAll: async () => all, openWindow: async (url) => { done.push(`new window ${url}`); } } };
  const cache = { match: async (key) => kept.get(key)?.clone(), put: async (key, value) => { kept.set(key, value); } };
  runInNewContext(await readFile(join(root, "public/service-worker.js"), "utf8"), { self, URL, Response, caches: { open: async () => cache } });
  const fire = async (name, event) => { let work; handlers[name]({ ...event, waitUntil: (promise) => { work = promise; } }); await work; };
  for (const id of inApp) await fire("message", { data: { type: "inchat:app" }, source: { id } });
  await fire("notificationclick", { action: "", notification: { data: { url: "/?chat=7" }, close: () => undefined } });
  return done;
}
test("a tapped notification opens INChat, never the download page", async () => {
  assert.deepEqual(await tapped([["download", "/get/"]]), ["new window /?chat=7"]);
  assert.deepEqual(await tapped([["download", "/get/"], ["tab", "/"]]), ["tab shows /?chat=7"]);
  assert.deepEqual(await tapped([["tab", "/"], ["app", "/"]], ["app"]), ["app shows /?chat=7"], "the app comes before a browser tab");
  assert.deepEqual(await tapped([["tab", "/"]], ["closed"]), ["new window /?chat=7"], "with the app closed, a new window opens in it");
});

test("contacts find each other, as far as each allows", async () => {
  const [esha, farid] = [await person("esha"), await person("farid")];
  const seen = async (who, other) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body.directory.find((item) => item.id === other.id).contact;
  const look = async (who, body) => { const answer = await call(who, "POST", "/people/from-contacts", body); assert.equal(answer.status, 200, JSON.stringify(answer.body)); return answer.body.ids; };
  assert.ok((await call(farid, "PUT", "/profile", { userId: farid.id, username: "farid", phone: "+91 98765 43210" })).status < 300);
  assert.deepEqual(await look(esha, { emails: [], phones: ["09876543210", "112233"], all: true }), [farid.id], "with or without the country code");
  assert.deepEqual([await seen(esha, farid), await seen(farid, esha), await seen(chandu, farid)], ["mine", "theirs", ""]);
  assert.deepEqual(await look(esha, { emails: ["ANIL@test.app"], phones: [] }), [anil.id]);
  assert.equal(await seen(esha, farid), "mine", "chosen contacts are added");
  await look(esha, { emails: ["anil@test.app"], phones: [], all: true });
  assert.deepEqual([await seen(esha, farid), await seen(esha, anil)], ["", "mine"], "the whole list takes the place of the old one");
  assert.equal((await call(esha, "DELETE", "/people/from-contacts")).status, 200);
  assert.deepEqual([await seen(esha, anil), await seen(anil, esha)], ["", ""]);
});

test("the download page names the version of the Android app", async () => {
  const [page, build] = await Promise.all(["public/get/index.html", "android/app/build.gradle"].map((file) => readFile(join(root, file), "utf8")));
  assert.equal(/var version = "([^"]+)"/.exec(page)[1], /versionName "([^"]+)"/.exec(build)[1]);
});

test("live location lasts up to seven days, and the server ends it", async () => {
  const start = (durationMinutes) => call(anil, "POST", "/location-shares", { userId: anil.id, recipientId: bhavya.id, consent: true, coords: { latitude: 17, longitude: 78, accuracy: 5 }, durationMinutes });
  for (const wrong of [0, 7 * 1440 + 1, 1.5]) assert.equal((await start(wrong)).status, 400);
  const { status, body } = await start(1440);
  assert.equal(status, 201, JSON.stringify(body));
  const hours = (Date.parse((body.share ?? body).expiresAt) - Date.now()) / 3_600_000;
  assert.ok(hours > 23.9 && hours <= 24, String(hours));
  assert.equal((await call(anil, "DELETE", `/location-shares/${(body.share ?? body).id ?? body.shareId}`, { userId: anil.id })).status, 200);
});
