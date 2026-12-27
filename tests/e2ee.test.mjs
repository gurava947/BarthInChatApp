// End-to-end encryption against the real server: what it can see, and what a dishonest one can do (docs/e2ee.md).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { roomOf } from "../src/e2ee/engine.ts";
import { startWorld } from "./helpers/e2ee.mjs";

let world, anil, bhavya;
const textOf = (opened) => opened.map((item) => item.problem ?? item.content?.text);

before(async () => {
  world = await startWorld();
  anil = await world.device("anil");
  bhavya = await world.device("bhavya");
  await world.connect(anil, bhavya);
});
after(() => world?.stop());

test("a new account gets its own identity, and its first device is signed", () => {
  assert.equal(anil.status.state, "ready");
  assert.equal(bhavya.status.state, "ready");
});

test("a message is read by the other person and by nobody in between", async () => {
  await world.send(anil, bhavya.id, { text: "mango-phrase-1 నమస్తే" });
  const { opened, chat } = await world.read(bhavya, anil.id);
  assert.deepEqual(textOf(opened), ["mango-phrase-1 నమస్తే"]);
  assert.equal(chat.messages.at(-1).text, "Update INChat");
  assert.equal(chat.sealed.on, true);
  await world.send(bhavya, anil.id, { text: "mango-phrase-2" });
  assert.deepEqual(textOf((await world.read(anil, bhavya.id)).opened), ["mango-phrase-1 నమస్తే", "mango-phrase-2"]);
  assert.ok(!(await world.everything()).includes("mango-phrase"));
});

test("a second device needs a yes, reads what comes after, and gets what was sent to its account", async () => {
  const laptop = await world.device("bhavya", "-laptop");
  assert.equal(laptop.status.state, "approve");
  await assert.rejects(laptop.engine.seal(roomOf(laptop.id, anil.id, false), [anil.id], false, { mid: "x", rev: 0, at: 0 }), { code: "not-approved" });
  // Nobody sends to it before it is let in.
  await anil.engine.sync();
  await world.send(anil, bhavya.id, { text: "before the yes" });
  assert.equal(textOf((await world.read(laptop, anil.id)).opened).at(-1), "waiting");
  await world.approve(laptop, bhavya);
  assert.equal(laptop.engine.status().state, "ready");
  await anil.engine.sync();
  await world.send(anil, bhavya.id, { text: "after the yes" });
  assert.equal(textOf((await world.read(laptop, anil.id)).opened).at(-1), "after the yes");
  assert.equal(textOf((await world.read(bhavya, anil.id)).opened).at(-1), "after the yes");
  // What this account sends from one device is read on the other.
  await world.send(laptop, anil.id, { text: "from the laptop" });
  assert.equal(textOf((await world.read(bhavya, anil.id)).opened).at(-1), "from the laptop");
  assert.equal(textOf((await world.read(anil, bhavya.id)).opened).at(-1), "from the laptop");
  world.laptop = laptop;
});

test("an edit takes the place of the first text, and the first text cannot come back", async () => {
  const sent = await world.send(anil, bhavya.id, { text: "tomorow" });
  await world.read(bhavya, anil.id);
  const room = roomOf(anil.id, bhavya.id, false);
  const inside = { ...sent.inside, rev: 1, text: "tomorrow", edited: true };
  const sealed = await anil.engine.seal(room, [bhavya.id], false, inside);
  assert.equal((await world.call(anil, "PUT", `/messages/${sent.id}/sealed`, { sealed })).status, 200);
  assert.equal(textOf((await world.read(bhavya, anil.id)).opened).at(-1), "tomorrow");
  assert.equal((await world.call(bhavya, "PUT", `/messages/${sent.id}/sealed`, { sealed })).status, 403);
  // The server puts the old one back.
  const [back] = await bhavya.engine.open([{ id: sent.id, room, by: anil.id, sealed: sent.sealed }]);
  assert.equal(back.problem, "changed");
  assert.equal(back.content.text, "tomorrow");
});

test("reactions, votes and pins are one sealed note, and only for the message they were made for", async () => {
  const sent = await world.send(anil, bhavya.id, { kind: "poll", text: "", poll: { question: "mango-phrase-poll", options: ["a", "b"] } });
  const other = await world.send(anil, bhavya.id, { text: "another" });
  await world.read(bhavya, anil.id);
  const room = roomOf(anil.id, bhavya.id, false);
  const note = { target: sent.mid, rev: 1, at: Date.now(), votes: [1], emoji: "mango-phrase-emoji" };
  const sealed = await bhavya.engine.seal(room, [anil.id], false, note, "inchat.note");
  assert.equal((await world.call(bhavya, "PUT", `/messages/${sent.id}/note`, { sealed })).status, 200);
  const { opened } = await world.read(anil, bhavya.id);
  assert.deepEqual(opened.find((item) => item.id === sent.id).notes[0].content.votes, [1]);
  const [moved] = await anil.engine.open([{ id: other.id, room, by: anil.id, sealed: other.sealed, notes: [{ by: bhavya.id, sealed }] }]);
  assert.deepEqual([moved.notes.length, moved.notesRefused], [0, 1]);
});

test("the server refuses anything readable in an encrypted chat", async () => {
  const last = (await world.members(anil, bhavya.id)).chat.messages.at(-1).id;
  const tries = [
    ["POST", "/messages", { senderId: anil.id, recipientId: bhavya.id, body: "plain" }],
    ["PATCH", `/messages/${last}`, { userId: anil.id, body: "plain" }],
    ["PUT", `/messages/${last}/reaction`, { userId: anil.id, emoji: "❤️" }],
    ["PUT", `/messages/${last}/pin`, { userId: anil.id, pinned: true }],
    ["POST", `/messages/${last}/forward`, { userId: anil.id, recipientId: bhavya.id }],
    ["POST", `/polls/${last}/votes`, { userId: anil.id, optionId: 0 }],
    ["POST", `/events/${last}/rsvp`, { userId: anil.id, response: "going" }],
    ["POST", "/location-shares", { userId: anil.id, recipientId: bhavya.id, consent: true, coords: { latitude: 1, longitude: 1, accuracy: 1 }, durationMinutes: 5 }],
  ];
  for (const [method, path, body] of tries) {
    const answer = await world.call(anil, method, path, body);
    assert.deepEqual([path, answer.status, answer.body.code], [path, 409, "update_app"]);
  }
});

test("messages that arrive out of order or while away are all read", async () => {
  const sent = [];
  for (const text of ["one", "two", "three"]) sent.push(await world.send(anil, bhavya.id, { text }));
  await bhavya.engine.sync();
  const room = roomOf(anil.id, bhavya.id, false);
  for (const at of [2, 0, 1]) {
    const [item] = await bhavya.engine.open([{ id: sent[at].id, room, by: anil.id, sealed: sent[at].sealed }]);
    assert.equal(item.content.text, ["one", "two", "three"][at]);
  }
});

test("a dishonest server: changed, replayed, or put under another name", async () => {
  const room = roomOf(anil.id, bhavya.id, false);
  const sent = await world.send(anil, bhavya.id, { text: "pay 100" });
  await bhavya.engine.sync();
  const spoiled = { ...sent.sealed, ciphertext: `${sent.sealed.ciphertext.slice(0, 60)}${sent.sealed.ciphertext[60] === "A" ? "B" : "A"}${sent.sealed.ciphertext.slice(61)}` };
  const open = async (item) => (await bhavya.engine.open([{ room, by: anil.id, sealed: sent.sealed, ...item }]))[0];
  assert.equal((await open({ id: sent.id, sealed: spoiled })).problem, "changed");
  const fromOther = await open({ id: 900_001, by: bhavya.id });
  assert.ok(["untrusted", "changed"].includes(fromOther.problem) && !fromOther.content);
  assert.equal((await open({ id: sent.id })).content.text, "pay 100");
  assert.equal((await open({ id: 900_002 })).problem, "replayed");
  const elsewhere = await open({ id: 900_003, room: "some.other" });
  assert.ok(elsewhere.problem && !elsewhere.content);
});

test("a dishonest server: a hidden device gets nothing", async () => {
  const spy = await world.device("bhavya", "-spy"); // a sign-in that nobody has approved
  await anil.engine.sync();
  await world.send(anil, bhavya.id, { text: "not for the spy" });
  assert.equal(textOf((await world.read(spy, anil.id)).opened).at(-1), "waiting");
  assert.equal(textOf((await world.read(bhavya, anil.id)).opened).at(-1), "not for the spy");
  assert.equal((await world.call(bhavya, "DELETE", `/devices/${spy.deviceId}`)).status, 200);
});

test("a removed device reads nothing more: the key changes", async () => {
  const before = await world.send(anil, bhavya.id, { text: "both devices" });
  assert.equal(textOf((await world.read(world.laptop, anil.id)).opened).at(-1), "both devices");
  assert.equal((await world.call(bhavya, "DELETE", `/devices/${world.laptop.deviceId}`)).status, 200);
  await anil.engine.sync();
  const later = await world.send(anil, bhavya.id, { text: "one device" });
  assert.notEqual(later.sealed.session_id, before.sealed.session_id);
  const [item] = await world.laptop.engine.open([{ id: later.id, room: roomOf(anil.id, bhavya.id, false), by: anil.id, sealed: later.sealed }]);
  assert.equal(item.problem, "waiting");
  assert.equal(textOf((await world.read(bhavya, anil.id)).opened).at(-1), "one device");
});

test("the key changes after 100 messages", async () => {
  const room = roomOf(anil.id, bhavya.id, false);
  const ids = [];
  for (let at = 0; at < 205; at += 1) ids.push((await anil.engine.seal(room, [bhavya.id], false, { mid: `m${at}`, rev: 0, at, text: "x" })).session_id);
  const longest = Math.max(...[...new Set(ids)].map((id) => ids.filter((one) => one === id).length));
  assert.ok(longest <= 100, `one key was used for ${longest} messages`);
  await bhavya.engine.sync();
});

test("groups: a new member is asked about, reads nothing older, and one who left reads nothing newer", async () => {
  const chandu = await world.device("chandu");
  const divya = await world.device("divya");
  await world.connect(anil, chandu);
  const { body: { id: groupId } } = await world.call(anil, "POST", "/groups", { userId: anil.id, name: "Trip", memberIds: [bhavya.id, chandu.id] });
  const first = await world.send(anil, groupId, { text: "group one" });
  for (const who of [bhavya, chandu]) assert.deepEqual(textOf((await world.read(who, groupId)).opened), ["group one"]);
  // Divya joins by a link; the server says so, and nothing is sent until Anil has agreed.
  const { body: { code } } = await world.call(anil, "POST", "/folder-links", { userId: anil.id, name: "Trips", groupIds: [groupId] });
  assert.deepEqual((await world.call(divya, "POST", `/folder-links/${code}/join`, { userId: divya.id })).body.joined, [groupId]);
  const { others } = await world.members(anil, groupId);
  await assert.rejects(world.send(anil, groupId, { text: "too early" }), { code: "new-members", users: [divya.id] });
  await anil.engine.acceptMembers(groupId, others);
  await world.send(anil, groupId, { text: "group two" });
  assert.deepEqual(textOf((await world.read(divya, groupId)).opened), ["waiting", "group two"]);
  // Chandu leaves.
  const before = await world.send(anil, groupId, { text: "group three" });
  assert.equal((await world.call(chandu, "DELETE", `/chats/${groupId}`, { userId: chandu.id })).status, 200);
  const later = await world.send(anil, groupId, { text: "group four" });
  assert.notEqual(later.sealed.session_id, before.sealed.session_id);
  await chandu.engine.sync();
  const [item] = await chandu.engine.open([{ id: later.id, room: groupId, by: anil.id, sealed: later.sealed }]);
  assert.equal(item.problem, "waiting");
  assert.equal(textOf((await world.read(bhavya, groupId)).opened).at(-1), "group four");
  assert.ok(first);
  Object.assign(world, { chandu, divya, groupId });
});

test("Saved Messages are sealed for this account alone", async () => {
  const { body: { id } } = await world.call(anil, "POST", "/saved", { userId: anil.id });
  await world.send(anil, id, { text: "mango-phrase-saved" });
  assert.deepEqual(textOf((await world.read(anil, id)).opened), ["mango-phrase-saved"]);
});

test("the recovery key brings everything back on a new device; nothing else does", async () => {
  const { chandu } = world;
  await world.send(anil, chandu.id, { text: "keep this" });
  await world.read(chandu, anil.id);
  const key = await chandu.engine.createRecovery();
  assert.ok(key.replaceAll(" ", "").length >= 52);
  await world.send(chandu, anil.id, { text: "after the backup" });
  await chandu.engine.sync();
  // The phone is lost: only the account is left.
  const fresh = await world.device("chandu", "-new");
  assert.equal(fresh.status.state, "approve");
  assert.equal(fresh.status.canRecover, true);
  await assert.rejects(fresh.engine.useRecovery(`${key.slice(0, -1)}${key.at(-1) === "0" ? "8" : "0"}`), { code: "wrong-key" });
  const { writeRecoveryKey } = await import("../src/e2ee/engine.ts");
  await assert.rejects(fresh.engine.useRecovery(await writeRecoveryKey(crypto.getRandomValues(new Uint8Array(32)))), { code: "wrong-key" });
  await fresh.engine.useRecovery(key.toLowerCase());
  assert.equal(fresh.engine.status().state, "ready");
  assert.deepEqual(textOf((await world.read(fresh, anil.id)).opened), ["keep this", "after the backup"]);
  await anil.engine.sync();
  await world.send(anil, chandu.id, { text: "welcome back" });
  assert.equal(textOf((await world.read(fresh, anil.id)).opened).at(-1), "welcome back");
  // The key itself, and what it opens, never left the device.
  const all = await world.everything();
  for (const form of [key, key.replaceAll(" ", ""), key.toLowerCase()]) assert.ok(!all.includes(form));
});

test("a passkey opens the backup beside the recovery key, and only for whoever holds its secret", async () => {
  const esha = await world.device("esha", "", { fresh: true });
  await world.connect(anil, esha);
  await world.send(anil, esha.id, { text: "kept by a passkey" });
  await world.read(esha, anil.id);
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const id = "passkey-number-one";
  await assert.rejects(esha.engine.addPasskey(id, secret), { code: "no-backup" });
  const key = await esha.engine.createRecovery();
  await esha.engine.addPasskey(id, secret);
  assert.equal(esha.engine.status().passkey, true);
  const phone = await world.device("esha", "-new");
  assert.equal(phone.status.passkey, true);
  assert.deepEqual(await phone.engine.passkeys(), [id]);
  await assert.rejects(phone.engine.usePasskey(id, crypto.getRandomValues(new Uint8Array(32))), { code: "no-passkey" });
  await assert.rejects(phone.engine.usePasskey("another-passkey-id", secret), { code: "no-backup" });
  await phone.engine.usePasskey(id, secret);
  assert.equal(phone.engine.status().state, "ready");
  assert.deepEqual(textOf((await world.read(phone, anil.id)).opened), ["kept by a passkey"]);
  // The recovery key still opens it, and a new recovery key ends the passkey with the old backup.
  const tablet = await world.device("esha", "-tablet");
  await tablet.engine.useRecovery(key);
  assert.equal(tablet.engine.status().state, "ready");
  const all = await world.everything();
  for (const form of ["base64", "base64url", "hex"]) assert.ok(!all.includes(Buffer.from(secret).toString(form)));
  await tablet.engine.createRecovery();
  assert.equal(tablet.engine.status().passkey, false);
  assert.deepEqual(await tablet.engine.passkeys(), []);
});

test("a contact that starts over is noticed: nothing is sent until the change is accepted", async () => {
  const { divya } = world;
  await world.connect(anil, divya);
  await world.send(anil, divya.id, { text: "old identity" });
  await world.read(divya, anil.id);
  const code = await anil.engine.codeOf(divya.id);
  assert.deepEqual((await divya.engine.codeOf(anil.id)).digits, code.digits);
  assert.equal(code.digits.join("").length, 60);
  await anil.engine.verify(divya.id);
  assert.equal((await anil.engine.codeOf(divya.id)).verified, true);
  // Without the recovery key and without another device: a new identity, and what was sent before stays closed.
  const fresh = await world.device("divya", "-new");
  await fresh.engine.startOver();
  assert.equal(fresh.engine.status().state, "ready");
  assert.deepEqual(textOf((await world.read(fresh, anil.id)).opened), ["waiting"]);
  await anil.engine.sync();
  await assert.rejects(world.send(anil, divya.id, { text: "to whom?" }), { code: "identity-changed", users: [divya.id] });
  assert.deepEqual(await anil.engine.changedPeople([divya.id, bhavya.id]), [divya.id]);
  assert.notDeepEqual((await anil.engine.codeOf(divya.id)).digits, code.digits);
  await anil.engine.acceptIdentity(divya.id);
  await world.send(anil, divya.id, { text: "accepted" });
  assert.equal(textOf((await world.read(fresh, anil.id)).opened).at(-1), "accepted");
  // The old device of Divya sees that its account was taken over.
  await divya.engine.sync();
  assert.notEqual(divya.engine.status().state, "ready");
});

test("a dishonest server: a contact's keys are swapped on the way", async () => {
  const mallory = await world.device("mallory");
  world.tamper = (who, _method, path, answer) => {
    if (who !== bhavya || path !== "/e2ee/keys/query" || !answer.master_keys?.[`@${anil.id}:inchat`]) return;
    const swap = JSON.parse(JSON.stringify(answer));
    const text = JSON.stringify({ m: world.stolen.master_keys, s: world.stolen.self_signing_keys, d: world.stolen.device_keys }).replaceAll(mallory.id, anil.id);
    const { m, s, d } = JSON.parse(text);
    Object.assign(swap.master_keys, m); Object.assign(swap.self_signing_keys, s); Object.assign(swap.device_keys, d);
    return swap;
  };
  world.stolen = (await world.call(mallory, "POST", "/e2ee/keys/query", { device_keys: { [`@${mallory.id}:inchat`]: [] } })).body;
  await bhavya.engine.codeOf(anil.id).catch(() => undefined); // reads Anil's keys afresh
  // Keys that were renamed do not fit their signatures: they are thrown away and nothing is sent at all.
  await assert.rejects(world.send(bhavya, anil.id, { text: "for whom?" }), (cause) => ["no-devices", "identity-changed"].includes(cause.code));
  world.tamper = null;
  await bhavya.engine.codeOf(anil.id);
  await world.send(bhavya, anil.id, { text: "to the real one" });
  assert.equal(textOf((await world.read(anil, bhavya.id)).opened).at(-1), "to the real one");
});

test("files are sealed before they leave, and a changed file is refused", async () => {
  const bytes = new TextEncoder().encode("mango-phrase-file".repeat(50));
  const { bytes: sealed, key } = anil.engine.sealFile(bytes);
  assert.ok(!Buffer.from(sealed).includes("mango-phrase"));
  assert.deepEqual(bhavya.engine.openFile(sealed, key), bytes);
  sealed[10] ^= 1;
  assert.throws(() => bhavya.engine.openFile(sealed, key));
});

test("after all of that, the server holds no readable word", async () => {
  assert.ok(!(await world.everything()).includes("mango-phrase"));
});
