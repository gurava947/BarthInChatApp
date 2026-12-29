// Who may do what in a group: the owner, the admins with the rights they were given, and everyone else.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorld } from "./helpers/e2ee.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let world, anil, bhavya, chandu, divya, esha, id;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
const chatOf = async (who) => (await call(who, "GET", `/bootstrap?userId=${who.id}`)).body.chats.find((chat) => chat.id === id);
async function person(name) {
  const email = `${name}@test.app`;
  return { id: (await call({ email }, "POST", "/login", { name, email })).body.user.id, name, email };
}
const write = (who, body = "hello") => call(who, "POST", "/messages", { senderId: who.id, recipientId: id, body, kind: "text" });
const admin = (by, who, rights) => call(by, "PUT", `/groups/${id}/admins/${who.id}`, { userId: by.id, rights });
const plain = (by, who) => call(by, "DELETE", `/groups/${id}/admins/${who.id}?userId=${by.id}`);
const rules = (by, change) => call(by, "PUT", `/groups/${id}/rules`, { userId: by.id, ...change });
const add = (by, who) => call(by, "POST", `/groups/${id}/members`, { userId: by.id, memberIds: [who.id] });
const remove = (by, who) => call(by, "DELETE", `/groups/${id}/members/${who.id}?userId=${by.id}`);
const rename = (by, name) => call(by, "PATCH", `/groups/${id}`, { userId: by.id, name });

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya, chandu, divya, esha] = [await person("anil"), await person("bhavya"), await person("chandu"), await person("divya"), await person("esha")];
  for (const one of [bhavya, chandu, divya]) await world.connect(anil, one);
  await world.connect(bhavya, esha);
  await world.connect(chandu, esha);
  id = (await call(anil, "POST", "/groups", { userId: anil.id, name: "Home", memberIds: [bhavya.id, chandu.id, divya.id] })).body.id;
});
after(() => world?.stop());

test("a new group is as before: everyone writes, and only the owner changes it", async () => {
  const { group } = await chatOf(chandu);
  assert.deepEqual(group.rules, { write: "everyone", media: "everyone", add: "admins" });
  assert.deepEqual(group.members.map((member) => member.admin ?? null), [null, null, null, null]);
  assert.equal((await write(chandu)).status, 201);
  for (const refused of [await admin(bhavya, chandu, ["info"]), await rules(bhavya, { write: "admins" }), await rename(bhavya, "Mine"), await add(bhavya, esha)]) assert.equal(refused.status, 403);
});

test("the owner makes any number of people admins, and each has only the rights chosen for them", async () => {
  assert.equal((await admin(anil, bhavya, ["info", "add", "nonsense"])).status, 200);
  assert.equal((await admin(anil, chandu, ["remove", "rules"])).status, 200);
  const { members } = (await chatOf(divya)).group;
  assert.deepEqual(Object.fromEntries(members.map((member) => [member.name, member.admin ?? null])), { anil: null, bhavya: ["info", "add"], chandu: ["remove", "rules"], divya: null });
  assert.equal((await rename(bhavya, "Our home")).status, 200);
  assert.equal((await rename(chandu, "No")).status, 403);
  assert.equal((await add(bhavya, esha)).status, 200);
  assert.equal((await remove(bhavya, esha)).status, 403);
  assert.equal((await remove(chandu, esha)).status, 200);
  assert.equal((await remove(chandu, anil)).status, 403, "nobody takes the owner out");
  assert.equal((await remove(chandu, bhavya)).status, 403, "and only the owner takes an admin out");
  assert.equal((await admin(bhavya, divya, [])).status, 403, "an admin makes no admins");
  assert.equal((await admin(anil, anil, [])).status, 400);
  assert.equal((await admin(anil, esha, [])).status, 404, "not somebody from outside");
});

test("an admin with that right deletes what others wrote, for everyone", async () => {
  const { body: { id: messageId } } = await write(divya, "to be deleted");
  const erase = (who) => call(who, "POST", "/messages/delete", { userId: who.id, messageIds: [messageId], everyone: true });
  assert.deepEqual((await erase(bhavya)).body.deleted, []);
  await admin(anil, bhavya, ["info", "add", "delete"]);
  assert.deepEqual((await erase(bhavya)).body.deleted, [messageId]);
  const { body: { id: second } } = await write(divya, "and this by the owner");
  assert.equal((await call(anil, "DELETE", `/messages/${second}?userId=${anil.id}&everyone=1`)).status, 200);
});

test("only admins write: nothing gets in another way", async () => {
  const { body: { id: elsewhere } } = await call(divya, "POST", "/messages", { senderId: divya.id, recipientId: anil.id, body: "from a chat of two", kind: "text" });
  const later = await call(divya, "POST", "/scheduled", { userId: divya.id, recipientId: id, body: "later", sendAt: new Date(Date.now() + 3600_000).toISOString() });
  assert.equal(later.status, 201);
  assert.equal((await rules(chandu, { write: "admins" })).status, 200);
  const refused = await write(divya);
  assert.deepEqual([refused.status, refused.body.code], [403, "admins_only"]);
  assert.equal((await call(divya, "POST", `/messages/${elsewhere}/forward`, { userId: divya.id, recipientId: id })).status, 403);
  assert.equal((await call(divya, "POST", "/location-shares", { senderId: divya.id, recipientId: id, consent: true, latitude: 17, longitude: 78 })).status, 403);
  assert.equal((await call(divya, "POST", "/scheduled", { userId: divya.id, recipientId: id, body: "later", sendAt: new Date(Date.now() + 3600_000).toISOString() })).status, 403);
  assert.equal((await call(divya, "POST", `/scheduled/${later.body.id}/send`, { userId: divya.id })).status, 409, "one that was waiting does not go either");
  for (const who of [anil, bhavya, chandu]) assert.equal((await write(who)).status, 201, who.name);
  assert.equal((await rules(chandu, { write: "everyone" })).status, 200);
  assert.equal((await write(divya)).status, 201);
});

test("photos and files only from admins, and adding people for everyone", { skip: process.env.INCHAT_TEST_DATABASE_URL ? "uploads need a bucket there" : false }, async () => {
  const photo = async (who) => {
    const mediaId = (await call(who, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": who.id, "X-File-Name": "a.png" })).body.media.id;
    return call(who, "POST", "/messages", { senderId: who.id, recipientId: id, kind: "media", mediaIds: [mediaId], body: "" });
  };
  assert.equal((await photo(divya)).status, 201);
  assert.equal((await rules(anil, { media: "admins", add: "everyone" })).status, 200);
  assert.deepEqual((await chatOf(divya)).group.rules, { write: "everyone", media: "admins", add: "everyone" });
  assert.equal((await photo(divya)).body.code, "admins_only_files");
  assert.equal((await photo(bhavya)).status, 201);
  assert.equal((await write(divya)).status, 201, "words still go");
  await world.connect(divya, esha);
  assert.equal((await add(divya, esha)).status, 200);
  assert.equal((await rules(anil, { write: "nobody" })).status, 400);
});

test("no longer an admin, no longer the rights; an owner who leaves is followed by an admin", async () => {
  assert.equal((await plain(bhavya, chandu)).status, 403);
  assert.equal((await plain(anil, bhavya)).status, 200);
  assert.equal((await rename(bhavya, "No")).status, 403);
  assert.equal((await call(anil, "DELETE", `/chats/${id}`, { userId: anil.id })).status, 200);
  const { group } = await chatOf(divya);
  assert.equal(group.ownerId, chandu.id, "bhavya comes first by name, but chandu is the admin");
  assert.equal((await rename(chandu, "Mine now")).status, 200);
});
