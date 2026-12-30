// Groups are not part of INChat now (INCHAT_GROUPS is not set). What groups held stays in the database, out of sight, and
// comes back when they are turned on again. Saved Messages, which is kept the same way, is not touched.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorld } from "./helpers/e2ee.mjs";

let world, anil, bhavya, group, link, told;
const call = (who, method, path, body) => world.call(who, method, path, body);
const boot = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body;
const person = async (name) => { const email = `${name}@test.app`; const { body } = await world.call({ email }, "POST", "/login", { name, email }); return { name, email, id: body.user.id }; };
const say = (who, to, body) => call(who, "POST", "/messages", { senderId: who.id, recipientId: to, body, kind: "text", clientId: crypto.randomUUID() });

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "", INCHAT_GROUPS: "1" } });
  [anil, bhavya] = [await person("anil"), await person("bhavya")];
  await world.connect(anil, bhavya);
  group = (await call(anil, "POST", "/groups", { userId: anil.id, name: "Trip", memberIds: [bhavya.id] })).body.id;
  told = (await say(anil, group, "tickets are booked")).body;
  link = (await call(anil, "POST", "/folder-links", { name: "Trips", groupIds: [group] })).body.code;
  assert.ok(group && link);
  await world.restart({ INCHAT_GROUPS: "" });
});
after(() => world?.stop());

test("no group is shown, counted or found", async () => {
  const { chats } = await boot(bhavya);
  assert.deepEqual(chats.map((chat) => chat.name), ["anil"]);
  assert.ok(!JSON.stringify(await boot(bhavya)).includes("tickets are booked"));
});

test("the server takes nothing for a group", async () => {
  const no = async (who, method, path, body) => { const answer = await call(who, method, path, body); assert.ok([403, 404, 410].includes(answer.status), `${method} ${path}: ${answer.status}`); };
  await no(anil, "POST", "/groups", { userId: anil.id, name: "New", memberIds: [bhavya.id] });
  await no(anil, "POST", `/groups/${group}/members`, { memberIds: [bhavya.id] });
  await no(anil, "PATCH", `/groups/${group}`, { name: "Other" });
  await no(bhavya, "GET", `/folder-links/${link}`);
  await no(bhavya, "POST", `/folder-links/${link}/join`, {});
  await no(bhavya, "PUT", `/messages/${told.id}/reaction`, { userId: bhavya.id, emoji: "👍" });
  assert.equal((await say(bhavya, group, "hello all")).status, 403);
});

test("Saved Messages and chats of two go on", async () => {
  const { id } = (await call(anil, "POST", "/saved", { userId: anil.id })).body;
  assert.equal((await say(anil, id, "buy milk")).status, 201);
  assert.equal((await say(anil, bhavya.id, "hi")).status, 201);
  const saved = (await boot(anil)).chats.find((chat) => chat.id === id);
  assert.deepEqual([saved.group.kind, saved.messages.at(-1).body ?? saved.messages.at(-1).text], ["saved", "buy milk"]);
});

test("turned on again, everything is where it was", async () => {
  await world.restart({ INCHAT_GROUPS: "1" });
  const chat = (await boot(bhavya)).chats.find((one) => one.id === group);
  assert.equal(chat.name, "Trip");
  assert.equal(chat.messages.at(-1).body ?? chat.messages.at(-1).text, "tickets are booked");
});

test("an account that goes takes its groups along, also while they are out of sight", async () => {
  await world.restart({ INCHAT_GROUPS: "" });
  const gone = await call({ ...anil, session: "fresh" }, "DELETE", "/account", { userId: anil.id, confirmationEmail: anil.email });
  assert.ok(gone.status < 300, JSON.stringify(gone.body));
  await world.restart({ INCHAT_GROUPS: "1" });
  const chat = (await boot(bhavya)).chats.find((one) => one.id === group);
  assert.equal(chat?.group.ownerId, bhavya.id, "the group goes on with the one who is left");
});
