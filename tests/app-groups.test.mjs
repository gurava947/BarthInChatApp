// Groups and Saved Messages with the app's own code on whole devices (tests/helpers/pages.mjs). No screens.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { approve, last, startPages, until } from "./helpers/pages.mjs";

const phrase = "guava-lantern-5582";
let pages, world, anna, ravi, meena, a1, r1, m1, group;
before(async () => {
  pages = await startPages({ port: 3800 + (process.pid % 90) });
  world = pages.world;
  [anna, ravi, meena] = [await pages.person("anna"), await pages.person("ravi"), await pages.person("meena")];
  await world.connect(anna, ravi);
  await world.connect(anna, meena);
  [a1, r1, m1] = [await pages.open(anna), await pages.open(ravi), await pages.open(meena)];
  group = (await a1.do(({ app, state }, members) => app.api.createGroup(state.me, "Trip", members), [ravi.id])).id;
});
after(() => pages?.stop());

test("a group is written and read encrypted, votes and all", async () => {
  await a1.read();
  await a1.send(group, `${phrase} first`);
  assert.equal((await last(r1, group)).text, `${phrase} first`);
  const poll = await a1.send(group, "", "poll", { question: `${phrase}?`, options: ["Yes", "No"] });
  await r1.chat(group);
  await r1.do(({ app, state }, id) => app.api.votePoll(state.me, id, 1), poll.id);
  await until(async () => (await last(a1, group)).payload.poll.options[0].votes === 1, "the vote");
  assert.equal((await last(a1, group)).payload.poll.options[0].voters[0].name, "ravi");
});

test("someone new is asked about first, and reads only what comes after", async () => {
  const { body: { code } } = await world.call(anna, "POST", "/folder-links", { userId: anna.id, name: "Trips", groupIds: [group] });
  await world.call(meena, "POST", `/folder-links/${code}/join`, { userId: meena.id });
  await a1.read();
  assert.deepEqual(await a1.do(({ app }, id) => app.sealingNow().newMembers(id), group), [meena.id]);
  await assert.rejects(a1.send(group, `${phrase} too early`), /Someone new/);
  await a1.do(({ app }, id) => app.sealingNow().acceptMembers(id), group);
  await a1.send(group, `${phrase} welcome`);
  const chat = await m1.chat(group, 3);
  assert.equal(chat.messages.at(-1).text, `${phrase} welcome`);
  assert.ok(!chat.messages.slice(0, -1).some((message) => message.text.includes(phrase)));
});

test("someone who left gets nothing more", async () => {
  await r1.do(({ app, state }, id) => app.api.deleteChat(state.me, id), group);
  await a1.read();
  const { id } = await a1.send(group, `${phrase} without ravi`);
  assert.equal((await last(m1, group)).text, `${phrase} without ravi`);
  const sealed = (await world.call(meena, "GET", `/bootstrap?userId=${meena.id}&scope=core`)).body.chats.find((chat) => chat.id === group).messages.find((message) => message.id === id).payload.sealed;
  await r1.read();
  // Even when a dishonest server hands it over.
  await r1.do((page, chatId, message, sealed, by) => page.tamper((url, value) => {
    const chat = value.chats?.[0];
    if (chat) value.chats.push({ ...chat, id: chatId, name: "Trip", group: { members: [], kind: "group" }, sealed: { on: true, after: 0, ready: true }, messages: [{ id: message, author: "them", time: "", createdAt: new Date().toISOString(), senderId: by, kind: "encrypted", payload: { kind: "encrypted", sealed, by, files: [] } }] });
    return value;
  }), group, id, sealed, anna.id);
  const shown = (await r1.chat(group, 3)).messages[0];
  assert.deepEqual([shown.text, shown.problem], ["", "waiting"]);
  await r1.do((page) => page.tamper(null));
});

test("Saved Messages open on the person's own approved devices", async () => {
  const { id } = await a1.do(({ app, state }) => app.api.openSavedMessages(state.me));
  await a1.read();
  const a2 = await pages.open(anna);
  await approve(a2, a1);
  await a1.send(id, `${phrase} to myself`);
  assert.equal((await last(a2, id)).text, `${phrase} to myself`);
});

test("the phrase is nowhere on the server", async () => assert.ok(!(await world.everything()).includes(phrase)));
