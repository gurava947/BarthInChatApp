// One account runs INChat: the one whose email is INCHAT_ADMIN_EMAIL (server/admin.mjs). It may write to anyone, stop an
// account, take a post away and read what was reported. It gets no way into the chats of other people.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { io } from "socket.io-client";
import { tokenFor } from "./helpers/auth.mjs";
import { startWorld } from "./helpers/e2ee.mjs";

let world, boss, anil, bhavya, chitra;
const call = (who, method, path, body) => world.call(who, method, path, body);
const boot = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body;
const person = async (name) => { const email = `${name}@test.app`; const { body } = await world.call({ email }, "POST", "/login", { name, email }); return { name, email, id: body.user.id }; };
const say = (who, to, body) => call(who, "POST", "/messages", { senderId: who.id, recipientId: to.id, body, kind: "text", clientId: crypto.randomUUID() });
const post = async (who, body) => (await call(who, "POST", "/feed", { userId: who.id, authorId: who.id, kind: "post", body, caption: body })).body;
const sockets = [];
/** The hosted server (Postgres) hears live events over HTTP, and speaks through Supabase, which no test listens to. */
const hosted = Boolean(process.env.INCHAT_TEST_DATABASE_URL);
/** A live connection. A test that fails leaves none open: they are closed at the end. */
async function live(who) {
  if (hosted) return { tell: async (event, payload) => (await call(who, "POST", "/realtime/events", { event, payload })).body.ack, next: async () => null, close: () => undefined };
  const socket = io(world.base.replace(/\/api$/, ""), { query: { userId: who.id }, auth: { accessToken: tokenFor(who.email) }, transports: ["websocket"] });
  sockets.push(socket);
  await new Promise((resolve, reject) => { socket.on("connect", resolve); socket.on("connect_error", reject); });
  return {
    tell: (event, payload) => new Promise((resolve) => { if (event === "call:end") { socket.emit(event, payload); resolve(null); } else socket.emit(event, payload, resolve); }),
    next: (name) => new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error(`${name} did not come`)), 3000);
      socket.once(name, (event) => { clearTimeout(late); resolve(event); });
    }),
    close: () => socket.close(),
  };
}
/** Rings, is answered, and hangs up. Or the refusal that the caller got. */
async function ring(from, to, kind = "voice") {
  const [one, other] = [await live(from), await live(to)];
  try {
    const started = await one.tell("call:start", { recipientId: to.id, kind });
    if (!started.callId) return started;
    const { callId } = started;
    const incoming = other.next("call:incoming");
    assert.equal((await one.tell("call:ready", { callId })).ready, true);
    const rang = await incoming;
    if (!hosted) assert.deepEqual([rang.callId, rang.callerId, rang.kind], [callId, from.id, kind]);
    assert.equal((await other.tell("call:accept", { callId })).accepted, true);
    const ended = one.next("call:ended");
    await one.tell("call:end", { callId });
    await ended;
    return started;
  } finally { one.close(); other.close(); }
}
const callsRule = (who, to, never = []) => call(who, "PUT", "/settings", { userId: who.id, privacy: { who: { calls: { to, always: [], never } } } });
const postId = (made) => made.post?.id ?? made.id;

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "", INCHAT_ADMIN_EMAIL: "Boss@Test.app" } });
  [boss, anil, bhavya, chitra] = [await person("boss"), await person("anil"), await person("bhavya"), await person("chitra")];
  await world.connect(anil, bhavya);
  assert.equal((await say(anil, bhavya, "only between us two")).status, 201);
});
after(() => { for (const socket of sockets) socket.close(); return world?.stop(); });

test("only the account with the admin email is told it is the admin", async () => {
  assert.equal((await boot(boss)).user.admin, true);
  assert.equal((await boot(anil)).user.admin, undefined);
});

test("every admin address is closed to everyone else", async () => {
  for (const [method, path, body] of [
    ["GET", "/admin/overview"], ["GET", "/admin/people"], ["GET", "/admin/reports"],
    ["POST", "/admin/chats", { personId: bhavya.id }], ["PUT", `/admin/people/${bhavya.id}/stopped`, { stopped: true }],
    ["DELETE", "/admin/posts/any"], ["PUT", "/admin/reports/1", { handled: true }],
  ]) assert.equal((await call(anil, method, path, body)).status, 404, `${method} ${path}`);
});

test("without the setting nobody is the admin", async () => {
  await world.restart({ INCHAT_ADMIN_EMAIL: "" });
  assert.equal((await call(boss, "GET", "/admin/overview")).status, 404);
  assert.equal((await boot(boss)).user.admin, undefined);
  await world.restart({});
});

test("the admin writes to someone who never accepted, and they see who it is", async () => {
  assert.equal((await say(boss, anil, "hello")).status, 403);
  assert.equal((await call(boss, "POST", "/admin/chats", { personId: anil.id })).status, 201);
  assert.equal((await say(boss, anil, "hello from the admin")).status, 201);
  const chat = (await boot(anil)).chats.find((one) => one.id === boss.id);
  assert.equal(chat.admin, true);
  assert.equal(chat.messages.at(-1).text, "hello from the admin");
  assert.equal((await say(anil, boss, "hello back")).status, 201);
  assert.equal((await boot(boss)).chats.find((one) => one.id === anil.id).messages.at(-1).text, "hello back");
});

test("a chat opened that way opens nothing private", async () => {
  const now = await boot(anil);
  assert.ok(!now.chats.find((one) => one.id === bhavya.id).admin);
  assert.equal((await call(anil, "PUT", "/settings", { userId: anil.id, privacy: { privateAccount: true } })).status, 200);
  const made = await post(anil, "for my friends");
  assert.ok(postId(made), JSON.stringify(made));
  await call(anil, "POST", "/updates", { userId: anil.id, body: "a story for friends" });
  await call(anil, "POST", "/notes", { userId: anil.id, body: "a note for friends" });
  const seen = JSON.stringify(await boot(boss));
  for (const words of ["for my friends", "a story for friends", "a note for friends", "only between us two"]) assert.ok(!seen.includes(words), words);
  assert.ok(JSON.stringify(await boot(bhavya)).includes("a story for friends"));
  assert.equal((await boot(boss)).directory.find((one) => one.id === anil.id).status, "available");
});

test("voice and video calls go both ways in a chat the admin opened, and stand in both lists", async () => {
  for (const [from, to, kind] of [[boss, anil, "voice"], [anil, boss, "video"]]) {
    const made = await ring(from, to, kind);
    assert.ok(made.callId, JSON.stringify(made));
  }
  for (const who of [boss, anil]) assert.deepEqual((await boot(who)).calls.map((one) => one.kind).sort(), ["video", "voice"], who.name);
});

test("nobody is rung who turned calls off, and without the chat there is no call", async () => {
  await callsRule(anil, "nobody");
  assert.match((await ring(boss, anil)).error, /does not take calls/);
  await callsRule(anil, "contacts", [boss.id]);
  assert.match((await ring(boss, anil)).error, /does not take calls/);
  await callsRule(anil, "contacts");
  assert.ok((await ring(boss, anil)).callId);
  assert.ok((await ring(boss, chitra)).error);
  assert.ok((await ring(chitra, boss)).error);
});

test("the admin has no part in a call of two others", async () => {
  const [one, other, third] = [await live(anil), await live(bhavya), await live(boss)];
  try {
    const { callId } = await one.tell("call:start", { recipientId: bhavya.id, kind: "voice" });
    const incoming = other.next("call:incoming");
    await one.tell("call:ready", { callId });
    await incoming;
    assert.ok((await third.tell("call:accept", { callId })).error);
    assert.equal((await other.tell("call:accept", { callId })).accepted, true);
    assert.ok((await third.tell("call:signal", { callId, toUserId: anil.id, description: { type: "offer", sdp: "x" } })).error);
    assert.ok(!(await boot(boss)).calls.some((entry) => String(entry.id) === String(callId)));
    const ended = one.next("call:ended");
    await one.tell("call:end", { callId });
    await ended;
  } finally { for (const line of [one, other, third]) line.close(); }
});

test("the admin cannot read a chat of two others", async () => {
  assert.ok([403, 404].includes((await call(boss, "GET", `/chats/${bhavya.id}/messages?before=1000`)).status));
  const own = await call(boss, "GET", `/chats/${anil.id}/messages?before=1000`);
  assert.equal(own.status, 200);
  assert.ok(!JSON.stringify(own.body).includes("only between us two"));
  assert.equal((await call(boss, "GET", `/bootstrap?userId=${anil.id}`)).status, 403);
  for (const path of ["/admin/overview", "/admin/people", "/admin/reports"]) assert.ok(!JSON.stringify((await call(boss, "GET", path)).body).includes("only between us two"), path);
});

test("someone who blocks the admin hears nothing more", async () => {
  await call(bhavya, "PUT", `/blocks/${boss.id}`, { userId: bhavya.id, blocked: true });
  assert.equal((await call(boss, "POST", "/admin/chats", { personId: bhavya.id })).status, 403);
  assert.equal((await say(boss, bhavya, "hello?")).status, 403);
  assert.ok((await ring(boss, bhavya)).error);
});

test("a chat with the admin can be deleted, and becomes a friendship when both want it", async () => {
  assert.equal((await call(boss, "POST", "/admin/chats", { personId: chitra.id })).status, 201);
  await world.connect(chitra, boss);
  assert.equal((await boot(boss)).directory.find((one) => one.id === chitra.id).status, "connected");
  assert.equal((await boot(boss)).chats.filter((one) => one.id === chitra.id).length, 1);
  assert.equal((await call(chitra, "DELETE", `/chats/${boss.id}`, { userId: chitra.id })).status, 200);
  assert.ok(!(await boot(chitra)).chats.some((one) => one.id === boss.id));
  assert.equal((await say(boss, chitra, "still there?")).status, 403);
});

test("the list of people has names and counts, and no addresses", async () => {
  const { body } = await call(boss, "GET", "/admin/people");
  assert.deepEqual(body.people.map((one) => one.name).sort(), ["anil", "bhavya", "boss", "chitra"]);
  assert.ok(!JSON.stringify(body).includes("@test.app"));
  assert.deepEqual((await call(boss, "GET", "/admin/people?q=BHAV")).body.people.map((one) => one.name), ["bhavya"]);
  const { people, newPeople, activePeople } = (await call(boss, "GET", "/admin/overview")).body;
  assert.deepEqual([people, newPeople, activePeople], [4, 4, 4]);
});

test("a stopped account is shut out until it is let in again", async () => {
  assert.equal((await call(boss, "PUT", `/admin/people/${chitra.id}/stopped`, { stopped: true })).status, 200);
  const shut = await call(chitra, "GET", `/bootstrap?userId=${chitra.id}`);
  assert.deepEqual([shut.status, shut.body.code], [403, "stopped"]);
  assert.equal((await call(chitra, "POST", "/login", { name: "chitra", email: chitra.email })).body.code, "stopped");
  assert.equal((await say(chitra, anil, "hi")).status, 403);
  await call(boss, "POST", "/admin/chats", { personId: chitra.id });
  const caller = await live(boss);
  assert.match((await caller.tell("call:start", { recipientId: chitra.id, kind: "voice" })).error ?? "", /stopped/);
  caller.close();
  assert.equal((await call(boss, "GET", "/admin/overview")).body.stopped, 1);
  await call(boss, "PUT", `/admin/people/${chitra.id}/stopped`, { stopped: false });
  assert.equal((await call(chitra, "GET", `/bootstrap?userId=${chitra.id}`)).status, 200);
});

test("the admin cannot be stopped", async () => {
  assert.equal((await call(boss, "PUT", `/admin/people/${boss.id}/stopped`, { stopped: true })).status, 400);
});

test("a public post is taken away, also when its author has blocked the admin; a private one only when it was reported", async () => {
  const open = postId(await post(bhavya, "buy followers here"));
  assert.equal((await call(boss, "DELETE", `/admin/posts/${open}`)).status, 200);
  assert.ok(!JSON.stringify((await boot(chitra)).feed).includes("buy followers here"));
  const closed = postId(await post(anil, "a hidden post"));
  assert.equal((await call(boss, "DELETE", `/admin/posts/${closed}`)).status, 404);
  assert.equal((await call(bhavya, "POST", "/reports", { userId: bhavya.id, targetId: `post:${closed}`, reason: "Spam", details: "" })).status, 201);
  const [report] = (await call(boss, "GET", "/admin/reports")).body.reports;
  assert.deepEqual([report.reason, report.reporter.name, report.target.kind, report.target.name, report.target.text], ["Spam", "bhavya", "post", "anil", "a hidden post"]);
  assert.equal((await call(boss, "DELETE", `/admin/posts/${closed}`)).status, 200);
});

test("a report about a person carries what the reporter wrote, and no messages", async () => {
  await call(anil, "POST", "/reports", { userId: anil.id, targetId: bhavya.id, reason: "Scam or fraud", details: "asked me for money" });
  const { reports } = (await call(boss, "GET", "/admin/reports")).body;
  const report = reports.find((one) => one.target.id === bhavya.id);
  assert.deepEqual([report.details, report.target.kind, report.target.name], ["asked me for money", "person", "bhavya"]);
  assert.ok(!JSON.stringify(reports).includes("only between us two"));
  assert.equal((await call(boss, "GET", "/admin/overview")).body.reports, 1);
  assert.equal((await call(boss, "PUT", `/admin/reports/${report.id}`, { handled: true })).status, 200);
  assert.ok(!(await call(boss, "GET", "/admin/reports")).body.reports.some((one) => one.id === report.id));
  assert.equal((await call(boss, "GET", "/admin/overview")).body.reports, 0);
});
