// Deleting: what goes, from whom, whether anything of it is left, and which animation the other side sees.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { io } from "socket.io-client";
import { tokenFor } from "./helpers/auth.mjs";
import { startWorld } from "./helpers/e2ee.mjs";

// On Postgres the server runs the way it is hosted: live events come another way, not through these sockets.
const hosted = Boolean(process.env.INCHAT_TEST_DATABASE_URL);
const onFile = { skip: hosted ? "looks into the file of the database, and uses sockets" : false };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let world, anil, bhavya, chandu;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
const boot = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body;
const words = async (who, id) => (await boot(who)).chats.find((chat) => chat.id === id).messages.map((message) => message.text);
const calls = async (who) => (await boot(who)).calls.map((one) => one.id);
async function person(name) {
  const email = `${name}@test.app`;
  return { id: (await call({ email }, "POST", "/login", { name, email })).body.user.id, name, email };
}
const write = async (from, to, body) => (await call(from, "POST", "/messages", { senderId: from.id, recipientId: to, body, kind: "text" })).body.id;
async function photo(from, to) {
  const mediaId = (await call(from, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": from.id, "X-File-Name": "a.png" })).body.media.id;
  const { status, body } = await call(from, "POST", "/messages", { senderId: from.id, recipientId: to, kind: "media", mediaIds: [mediaId], body: "" });
  assert.equal(status, 201, JSON.stringify(body));
  return { id: body.id, mediaId };
}
const open = new Set();
async function live(who) {
  const socket = io(world.base.replace(/\/api$/, ""), { query: { userId: who.id }, auth: { accessToken: tokenFor(who.email) }, transports: ["websocket"] });
  await new Promise((resolve, reject) => { socket.on("connect", resolve); socket.on("connect_error", reject); });
  open.add(socket);
  return Object.assign(socket, { next: (fits, name = "data:changed") => new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("the event did not come")), 3000);
    socket.on(name, (event) => { if (fits(event)) { clearTimeout(late); resolve(event); } });
  }) });
}
/** A call that was hung up: one line in the history of both. */
async function ring(from, to) {
  const one = await live(from), other = await live(to);
  try {
    const started = await new Promise((resolve) => one.emit("call:start", { recipientId: to.id, kind: "voice" }, resolve));
    const ended = one.next((event) => event.callId === started.callId, "call:ended");
    one.emit("call:end", { callId: started.callId });
    await ended;
  } finally { one.close(); other.close(); }
}
const rows = (table) => { const db = new DatabaseSync(join(world.folder, "db.sqlite"), { readOnly: true }); try { return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n); } finally { db.close(); } };
const clear = (who, other, more = {}) => call(who, "DELETE", `/chats/${other}/history`, { userId: who.id, ...more });

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya, chandu] = [await person("anil"), await person("bhavya"), await person("chandu")];
  await world.connect(anil, bhavya);
  await world.connect(anil, chandu);
});
after(() => { for (const socket of open) socket.close(); return world?.stop(); });

test("clearing a chat takes its calls too, and what both have cleared is kept nowhere", onFile, async () => {
  await write(anil, bhavya.id, "one");
  const { mediaId } = await photo(bhavya, anil.id);
  await ring(anil, bhavya);
  await ring(anil, chandu);
  assert.equal((await calls(anil)).length, 2);
  assert.equal((await clear(anil, bhavya.id)).status, 200);
  assert.deepEqual(await words(anil, bhavya.id), []);
  assert.equal((await calls(anil)).length, 1, "the call with somebody else stays");
  assert.equal((await words(bhavya, anil.id)).length, 2, "the other one keeps everything");
  assert.equal((await calls(bhavya)).length, 1);
  assert.equal((await call(bhavya, "GET", `/media/${mediaId}?userId=${bhavya.id}`)).status, 200);
  await clear(bhavya, anil.id);
  assert.equal(rows("messages"), 0);
  assert.equal(rows("media_files"), 0);
  assert.equal(rows("hidden_messages"), 0);
  assert.equal(rows("calls"), 1);
});

test("clearing for both takes the words, photos and calls of both, and says which animation was chosen", onFile, async () => {
  await write(anil, bhavya.id, "mine");
  await write(bhavya, anil.id, "theirs");
  await photo(bhavya, anil.id);
  await write(anil, chandu.id, "another chat");
  await ring(bhavya, anil);
  const there = await live(bhavya);
  const heard = there.next((event) => event.type === "chat-cleared");
  assert.equal((await clear(anil, bhavya.id, { everyone: true, effect: "shatter" })).status, 200);
  const event = await heard;
  assert.deepEqual([event.contactId, event.effect], [anil.id, "shatter"], "the chat is named as this person knows it");
  there.close();
  for (const [who, other] of [[anil, bhavya], [bhavya, anil]]) assert.deepEqual(await words(who, other.id), []);
  assert.deepEqual(await calls(bhavya), []);
  assert.equal(rows("messages"), 1, "only the other chat is left");
  assert.equal(rows("media_files"), 0);
  assert.deepEqual(await words(chandu, anil.id), ["another chat"]);
  assert.ok((await boot(anil)).chats.some((chat) => chat.id === bhavya.id), "the two stay connected");
});

test("between two people each message can be deleted for both, with the animation of the one who deletes", async () => {
  const theirs = await write(bhavya, anil.id, "written by Bhavya");
  const url = (id, who, more = "") => `/messages/${id}?userId=${who.id}${more}`;
  assert.equal((await call(anil, "DELETE", url(theirs, anil))).status, 404, "not without asking for both");
  assert.equal((await call(chandu, "DELETE", url(theirs, chandu, "&everyone=1"))).status, 404, "not by a third person");
  const there = hosted ? null : await live(bhavya);
  const heard = there?.next((event) => event.messageId === theirs);
  assert.equal((await call(anil, "DELETE", url(theirs, anil, "&everyone=1&effect=crumple"))).status, 200);
  if (there) assert.equal((await heard).effect, "crumple");
  const odd = await write(anil, bhavya.id, "mine");
  const heardOdd = there?.next((event) => event.messageId === odd && !event.senderId);
  await call(anil, "DELETE", url(odd, anil, "&effect=%3Cscript%3E"));
  if (there) assert.equal((await heardOdd).effect, undefined, "only an animation the app knows");
  there?.close();
  assert.deepEqual(await words(bhavya, anil.id), []);
});

test("in a group only the writer deletes for everyone, and nobody clears it for the others", async () => {
  const { body: group } = await call(anil, "POST", "/groups", { userId: anil.id, name: "Home", memberIds: [bhavya.id, chandu.id] });
  const hers = await write(bhavya, group.id, "hello all");
  assert.equal((await call(chandu, "DELETE", `/messages/${hers}?userId=${chandu.id}&everyone=1`)).status, 404);
  assert.equal((await clear(chandu, group.id, { everyone: true })).status, 400);
  assert.ok((await words(anil, group.id)).includes("hello all"));
  assert.equal((await call(bhavya, "DELETE", `/messages/${hers}?userId=${bhavya.id}`)).status, 200);
});

test("a message that each side deleted for itself is gone for good", onFile, async () => {
  const before = rows("messages");
  const id = await write(anil, bhavya.id, "twice deleted");
  const hide = (who) => call(who, "POST", "/messages/hide", { userId: who.id, messageIds: [id] });
  await hide(anil);
  assert.equal(rows("messages"), before + 1);
  await hide(bhavya);
  assert.equal(rows("messages"), before);
});

test("a device that was away hears which of the messages it keeps are gone", async () => {
  const [kept, gone, hidden] = [await write(anil, bhavya.id, "a"), await write(anil, bhavya.id, "b"), await write(anil, bhavya.id, "c")];
  const foreign = await write(anil, chandu.id, "d");
  await call(anil, "DELETE", `/messages/${gone}?userId=${anil.id}`);
  await call(bhavya, "POST", "/messages/hide", { userId: bhavya.id, messageIds: [hidden] });
  const { status, body } = await call(bhavya, "POST", "/messages/gone", { userId: bhavya.id, messageIds: [kept, gone, hidden, foreign] });
  assert.equal(status, 200);
  assert.deepEqual(body.gone, [gone, hidden, foreign]);
});

test("clearing on one side, then on the other, and for both at once, leaves empty chats", async () => {
  await write(anil, bhavya.id, "x");
  await write(bhavya, anil.id, "y");
  assert.equal((await clear(anil, bhavya.id, { effect: "pop" })).status, 200);
  assert.deepEqual([await words(anil, bhavya.id), (await words(bhavya, anil.id)).length > 1], [[], true]);
  assert.equal((await clear(bhavya, anil.id)).status, 200);
  await write(bhavya, anil.id, "z");
  assert.equal((await clear(bhavya, anil.id, { everyone: true })).status, 200);
  for (const [who, other] of [[anil, bhavya], [bhavya, anil]]) assert.deepEqual(await words(who, other.id), []);
  assert.equal((await call(bhavya, "DELETE", "/storage", { userId: bhavya.id })).status, 200);
});

test("several messages go together, and the other side hears it once", async () => {
  const mine = await write(anil, bhavya.id, "1"), theirs = await write(bhavya, anil.id, "2"), other = await write(anil, chandu.id, "3");
  const ofAnother = await write(chandu, anil.id, "4");
  const there = hosted ? null : await live(bhavya);
  const heard = there?.next((event) => event.messageIds);
  const remove = (who, ids, more) => call(who, "POST", "/messages/delete", { userId: who.id, messageIds: ids, ...more });
  assert.deepEqual((await remove(bhavya, [ofAnother, other], { everyone: true })).body.deleted, [], "nothing from a chat of others");
  assert.deepEqual((await remove(anil, [mine, theirs], {})).body.deleted, [mine], "without asking for both only one's own");
  const second = await write(anil, bhavya.id, "5");
  assert.deepEqual((await remove(anil, [second, theirs, 999999], { everyone: true, effect: "slide" })).body.deleted, [second, theirs]);
  if (there) { assert.deepEqual((await heard).messageIds, [mine]); there.close(); }
  assert.deepEqual((await words(chandu, anil.id)).slice(-2), ["3", "4"]);
});
