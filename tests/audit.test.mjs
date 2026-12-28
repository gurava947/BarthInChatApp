// Server side findings of the audit after 1.24.0: times in the server's own zone, reading past what was shown,
// disappearing messages that left their files, and news and presence that went to everyone.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startWorld } from "./helpers/e2ee.mjs";

let world, anil, bhavya;
const call = (who, method, path, body) => world.call(who, method, path, body);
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

before(async () => {
  // A hosted server's own clock is in UTC.
  world = await startWorld({ port: 5300 + (process.pid % 90), env: { INCHAT_E2EE: "", TZ: "UTC" } });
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
