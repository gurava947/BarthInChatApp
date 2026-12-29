// Things that were wrong up to 1.23.0: blocked people and posts, comments that stayed for ever, a history that was cleared
// for the other person too, groups that nobody could change, and requests without any limit.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { io } from "socket.io-client";
import { tokenFor } from "./helpers/auth.mjs";
import { startWorld } from "./helpers/e2ee.mjs";
import { wakeAt } from "../server/scheduled.mjs";

// On Postgres the server runs the way it is hosted: live updates come another way, not through these sockets.
const sockets = { skip: process.env.INCHAT_TEST_DATABASE_URL ? "no sockets on Postgres" : false };

let world, anil, bhavya, chandu, divya;
const call = (who, method, path, body) => world.call(who, method, path, body);
const boot = async (who, extra = "") => (await call(who, "GET", `/bootstrap?userId=${who.id}${extra}`)).body;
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
const publish = async (who, caption) => (await call(who, "POST", "/feed", { userId: who.id, kind: "post", caption })).body.post.id;
const comment = (who, postId, body, parentId) => call(who, "POST", `/feed/${postId}/comments`, { userId: who.id, body, parentId });
const commentsOf = async (who, postId) => (await call(who, "GET", `/feed/${postId}/comments?userId=${who.id}`)).body.comments.map((item) => item.body);
const block = (who, other, blocked) => call(who, "PUT", `/blocks/${other.id}`, { userId: who.id, blocked });
const group = async (owner, name, ...members) => {
  const { status, body } = await call(owner, "POST", "/groups", { userId: owner.id, name, memberIds: members.map((member) => member.id) });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
};
/** A live connection, and a way to wait for one event on it. */
async function live(who) {
  const socket = io(world.base.replace(/\/api$/, ""), { query: { userId: who.id }, auth: { accessToken: tokenFor(who.email) }, transports: ["websocket"] });
  await new Promise((resolve, reject) => { socket.on("connect", resolve); socket.on("connect_error", reject); });
  return Object.assign(socket, { next: (name, fits = () => true) => new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error(`${name} did not come`)), 3000);
    socket.on(name, (event) => { if (fits(event)) { clearTimeout(late); resolve(event); } });
  }) });
}
/** Rings and hangs up, which leaves one line in the call history of both. */
async function ring(from, to) {
  const [one, other] = [await live(from), await live(to)];
  try {
    const started = await new Promise((resolve) => one.emit("call:start", { recipientId: to.id, kind: "voice" }, resolve));
    assert.ok(started.callId, JSON.stringify(started));
    // Not data:changed: that also comes when the call starts, and the next call would find this one still going on.
    const ended = one.next("call:ended", (event) => event.callId === started.callId);
    one.emit("call:end", { callId: started.callId });
    await ended;
  } finally {
    one.close();
    other.close();
  }
}

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya, chandu, divya] = [await person("anil"), await person("bhavya"), await person("chandu"), await person("divya")];
  await world.connect(anil, bhavya);
  await world.connect(anil, divya);
  await world.connect(bhavya, chandu);
});
after(() => world?.stop());

test("a blocked person and the one who blocked them see nothing of each other's posts and comments", async () => {
  const mine = await publish(anil, "from Anil");
  const theirs = await publish(bhavya, "from Bhavya");
  const third = await publish(divya, "from Divya");
  assert.equal((await comment(bhavya, mine, "before the block")).status, 201);
  assert.equal((await comment(bhavya, third, "Bhavya was here")).status, 201);
  assert.equal((await block(anil, bhavya, true)).status, 200);
  for (const [who, other, post] of [[bhavya, anil, mine], [anil, bhavya, theirs]]) {
    const { feed } = await boot(who);
    assert.ok(!feed.some((item) => item.authorId === other.id));
    assert.ok(feed.some((item) => item.id === third), "other posts stay");
    assert.deepEqual((await call(who, "GET", `/feed?userId=${who.id}&postId=${post}`)).body.posts, []);
    assert.equal((await comment(who, post, "still here")).status, 404);
    for (const action of ["like", "repost", "save"]) assert.equal((await call(who, "POST", `/feed/${post}/${action}`, { userId: who.id })).status, 404, action);
    assert.equal((await call(who, "GET", `/feed/${post}/comments?userId=${who.id}`)).status, 404);
    assert.equal((await call(who, "GET", `/profiles/${other.id}?userId=${who.id}`)).body.visible, false);
  }
  assert.deepEqual(await commentsOf(anil, mine), []);
  assert.deepEqual(await commentsOf(anil, third), []);
  assert.deepEqual(await commentsOf(divya, third), ["Bhavya was here"]);
  assert.ok(!(await call(anil, "GET", `/notifications?userId=${anil.id}`)).body.items.some((item) => item.actorId === bhavya.id));
  await block(anil, bhavya, false);
  assert.deepEqual(await commentsOf(anil, mine), ["before the block"]);
  assert.ok((await boot(bhavya)).feed.some((item) => item.id === mine));
});

test("a comment can be deleted by its writer and by the owner of the post, with its replies", async () => {
  const post = await publish(anil, "say something");
  const first = (await comment(bhavya, post, "first")).body.comment.id;
  await comment(anil, post, "a reply", first);
  const second = (await comment(bhavya, post, "second")).body.comment.id;
  const remove = (who, id) => call(who, "DELETE", `/feed/${post}/comments/${id}?userId=${who.id}`);
  assert.equal((await remove(divya, first)).status, 404, "not by someone else");
  assert.equal((await remove(anil, first)).status, 200, "by the owner of the post");
  assert.deepEqual(await commentsOf(anil, post), ["second"]);
  assert.equal((await remove(bhavya, second)).status, 200, "by its writer");
  assert.equal((await remove(bhavya, second)).status, 404);
  assert.equal((await boot(anil)).feed.find((item) => item.id === post).commentCount, 0);
});

test("clearing the call history clears one's own only", sockets, async () => {
  await ring(anil, bhavya);
  await ring(anil, bhavya);
  const [newest] = (await boot(anil)).calls;
  assert.equal((await call(anil, "DELETE", `/calls/${newest.id}?userId=${anil.id}`)).status, 200);
  assert.equal((await boot(anil)).calls.length, 1);
  assert.equal((await boot(bhavya)).calls.length, 2);
  assert.equal((await call(anil, "DELETE", "/calls", { userId: anil.id })).body.deletedCalls, 1);
  assert.equal((await boot(anil)).calls.length, 0);
  assert.equal((await boot(bhavya)).calls.length, 2);
  assert.equal((await call(bhavya, "DELETE", "/calls", { userId: bhavya.id })).body.deletedCalls, 2);
  assert.equal((await boot(bhavya)).calls.length, 0);
  // Deleted for both: it leaves the other person's history too, and that person's open page hears of it.
  await ring(anil, bhavya);
  const [both] = (await boot(anil)).calls;
  assert.equal((await call(chandu, "DELETE", `/calls/${both.id}?userId=${chandu.id}&everyone=1`)).status, 404, "a stranger to the call cannot");
  assert.equal((await boot(bhavya)).calls.length, 1);
  const other = await live(bhavya);
  try {
    const heard = other.next("data:changed", (event) => event.type === "call-deleted" && event.callId === both.id);
    assert.equal((await call(anil, "DELETE", `/calls/${both.id}?userId=${anil.id}&everyone=1`)).body.deleted, true);
    await heard;
  } finally { other.close(); }
  assert.equal((await boot(anil)).calls.length, 0);
  assert.equal((await boot(bhavya)).calls.length, 0);
});

test("a private account's post that is shared in a chat stays private", async () => {
  const post = await publish(anil, "only for my people");
  const privacy = (value) => call(anil, "PUT", "/settings", { userId: anil.id, privacy: { privateAccount: value } });
  assert.equal((await privacy(true)).status, 200);
  const share = (from, to) => call(from, "POST", "/messages", { senderId: from.id, recipientId: to.id, kind: "feed", payload: { postId: post } });
  assert.equal((await share(bhavya, chandu)).status, 201);
  const shared = (chat) => chat.messages.findLast((message) => message.kind === "feed").payload.post;
  assert.equal(shared(await chatOf(chandu, bhavya.id)), null);
  assert.equal(shared(await chatOf(bhavya, chandu.id)).caption, "only for my people");
  assert.equal((await share(chandu, bhavya)).status, 404, "nobody shares what they cannot see");
  await privacy(false);
  assert.equal(shared(await chatOf(chandu, bhavya.id)).caption, "only for my people");
});

test("groups count when everything is read, and when the history is cleared", async () => {
  const id = await group(anil, "Everyone", bhavya, divya);
  await write(anil, id);
  assert.equal((await chatOf(divya, id)).unread, 1);
  await call(divya, "POST", "/messages/read-all", { userId: divya.id });
  assert.equal((await chatOf(divya, id)).unread, 0);
  await call(divya, "DELETE", "/storage", { userId: divya.id });
  assert.equal((await chatOf(divya, id)).messages.length, 0);
  assert.equal((await chatOf(bhavya, id)).messages.length, 1, "the others keep theirs");
});

test("a forwarded message that opens a chat counts as unread", async () => {
  const id = await write(anil, bhavya.id, "pass it on");
  assert.equal((await call(anil, "POST", `/messages/${id}/forward`, { userId: anil.id, recipientId: divya.id })).status, 201);
  assert.equal((await chatOf(divya, anil.id)).unread, 1);
});

test("the owner renames a group, adds people and takes them out; the others cannot", async () => {
  const id = await group(anil, "Old name", bhavya);
  await write(anil, id, "before Divya came");
  const rename = (who, name) => call(who, "PATCH", `/groups/${id}`, { userId: who.id, name });
  const add = (who, ...people) => call(who, "POST", `/groups/${id}/members`, { userId: who.id, memberIds: people.map((one) => one.id) });
  const remove = (who, other) => call(who, "DELETE", `/groups/${id}/members/${other.id}?userId=${who.id}`);
  assert.equal((await rename(bhavya, "Mine")).status, 403);
  assert.equal((await add(bhavya, chandu)).status, 403);
  assert.equal((await remove(bhavya, anil)).status, 403);
  assert.equal((await rename(anil, " ")).status, 400);
  assert.equal((await rename(anil, "New name")).status, 200);
  assert.equal((await chatOf(bhavya, id)).name, "New name");
  assert.equal((await add(anil, chandu)).status, 403, "only one's own connections");
  assert.equal((await add(anil, divya)).status, 200);
  assert.deepEqual((await chatOf(divya, id)).messages, [], "what was said before stays with those who were there");
  await write(bhavya, id, "welcome");
  assert.equal((await chatOf(divya, id)).messages.length, 1);
  assert.equal((await remove(anil, anil)).status, 400, "the owner leaves in another way");
  assert.equal((await remove(anil, divya)).status, 200);
  assert.equal(await chatOf(divya, id), undefined);
  assert.equal((await call(divya, "POST", "/messages", { senderId: divya.id, recipientId: id, body: "hi", kind: "text" })).status, 403);
  assert.equal((await chatOf(anil, id)).group.members.length, 2);
});

test("a place shared live in a group moves for everyone in it", sockets, async () => {
  const id = await group(anil, "Travellers", bhavya);
  const { body: { share } } = await call(anil, "POST", "/location-shares", { senderId: anil.id, recipientId: id, consent: true, latitude: 17, longitude: 78 });
  const socket = await live(bhavya);
  const moved = socket.next("location:update", (event) => event.id === share.id);
  assert.equal((await call(anil, "PATCH", `/location-shares/${share.id}`, { userId: anil.id, latitude: 18, longitude: 79 })).status, 200);
  assert.equal((await moved).latitude, 18);
  socket.close();
});

test("who is online can be asked without everything else, and keeps to the privacy rules", sockets, async () => {
  const socket = await live(anil);
  const seen = async (who) => (await call(who, "GET", `/presence?userId=${who.id}`)).body.people.find((one) => one.id === anil.id);
  assert.equal((await seen(bhavya)).online, true);
  await call(anil, "PUT", "/settings", { userId: anil.id, privacy: { who: { lastSeen: { to: "nobody", always: [], never: [] } } } });
  assert.deepEqual(await seen(bhavya), { id: anil.id, online: false, lastSeenAt: null });
  await call(anil, "PUT", "/settings", { userId: anil.id, privacy: { who: { lastSeen: { to: "everyone", always: [], never: [] } } } });
  socket.close();
});

test("signing in, or signing up, does not make everyone else load again", sockets, async () => {
  const socket = await live(bhavya);
  const heard = [];
  socket.on("data:changed", (event) => { if (event.type === "user") heard.push(event.userId); });
  await person("anil");
  await person("esha");
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(heard, []);
  socket.close();
});

test("a request without a body is refused, not a failure of the server", async () => {
  const post = await publish(anil, "x");
  for (const [method, path] of [["PATCH", `/feed/${post}`], ["POST", "/connection-requests"], ["POST", "/notes"], ["POST", "/groups"], ["POST", "/messages"]]) {
    const { status } = await call(anil, method, path);
    assert.ok(status >= 400 && status < 500, `${method} ${path}: ${status}`);
  }
});

test("one account cannot flood the others", async () => {
  const flooder = await person("flooder");
  const post = await publish(anil, "a target");
  const answers = [];
  for (let count = 0; count < 45; count += 1) answers.push((await comment(flooder, post, `spam ${count}`)).status);
  assert.equal(answers[0], 201);
  assert.equal(answers.at(-1), 429);
  assert.equal((await comment(anil, post, "a person")).status, 201, "others are not held up");
  assert.equal((await call(flooder, "POST", `/feed/${post}/like`, { userId: flooder.id })).status, 200, "other things still work");
});

test("a scheduled message still gets its wake-up call where Vercel has no follow routing", async () => {
  const tried = [];
  const makeQueue = async (routing) => ({ send: async (_topic, body, options) => {
    tried.push(routing);
    if (routing === "follow") throw new Error("Vqs-Routing: follow is not enabled for this project");
    assert.ok(body.sendAt && options.delaySeconds > 0);
  } });
  await wakeAt(new Date(Date.now() + 60_000).toISOString(), makeQueue);
  assert.deepEqual(tried, ["follow", "pin"]);
});
