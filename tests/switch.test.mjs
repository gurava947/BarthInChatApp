// Encryption of one chat, turned off and on again by a person: the app's own code on whole devices. The server may say what
// it likes; a chat stops being encrypted only on the word of somebody in it.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { approve, last, startPages, until } from "./helpers/pages.mjs";

const secret = "mango-lantern-7710", open = "paper-boat-3391";
let pages, world, anna, ravi, meena, a1, r1, r2, group;
before(async () => {
  pages = await startPages();
  world = pages.world;
  [anna, ravi, meena] = [await pages.person("anna"), await pages.person("ravi"), await pages.person("meena")];
  await world.connect(anna, ravi);
  await world.connect(anna, meena);
  [a1, r1] = [await pages.open(anna), await pages.open(ravi)];
  await a1.read();
  await a1.send(ravi.id, `${secret} one`);
  await r1.chat(anna.id);
});
after(() => pages?.stop());
const turn = (page, chatId, on) => page.do(({ app }, id, on) => app.sealingNow()[on ? "turnOn" : "turnOff"](id), chatId, on);
const lines = async (page, chatId) => (await page.chat(chatId)).messages.map((message) => message.kind === "notice" ? `${message.author}: ${message.text}` : message.problem && message.problem !== "restored" ? `(${message.problem})` : message.text);

test("turned off: both are told, what came before stays sealed, and what comes after is plain", async () => {
  assert.equal((await r1.chat(anna.id)).sealed.on, true);
  await turn(a1, ravi.id, false);
  for (const page of [a1, r1]) assert.equal((await page.chat(page === a1 ? ravi.id : anna.id)).sealed.on, false);
  assert.deepEqual(await lines(r1, anna.id), [`${secret} one`, "them: turned encryption off"]);
  await a1.send(ravi.id, `${open} two`);
  await r1.send(anna.id, `${open} three`);
  assert.deepEqual(await lines(a1, ravi.id), [`${secret} one`, "me: turned encryption off", `${open} two`, `${open} three`]);
  const { sealed, messages } = await r1.chat(anna.id);
  assert.deepEqual([sealed.on, sealed.off, messages.at(-1).sealed ?? false], [false, true, false], "it does not turn itself on again");
  const known = JSON.stringify((await world.call(ravi, "GET", `/bootstrap?userId=${ravi.id}`)).body);
  assert.ok(known.includes(open) && !known.includes(secret), "the server knows the plain ones, and only those");
  assert.ok(!(await world.everything()).includes(secret));
});

test("while it is off, a sealed message still takes a sealed reaction and a plain one a plain reaction", async () => {
  const [first, , second] = (await r1.chat(anna.id)).messages;
  await r1.do(({ app, state }, id) => app.api.reactToMessage(state.me, id, "👍"), first.id);
  await r1.do(({ app, state }, id) => app.api.reactToMessage(state.me, id, "❤️"), second.id);
  const [sealed, , plain] = await until(async () => { const { messages } = await a1.chat(ravi.id); return messages[0].reactions?.length && messages[2].reactions?.length && messages; }, "the reactions");
  assert.deepEqual([sealed.reactions[0].emoji, plain.reactions[0].emoji], ["👍", "❤️"]);
});

test("turned on again by the other one: new messages are sealed, and the plain ones in between are still there", async () => {
  await turn(r1, anna.id, true);
  assert.equal((await a1.chat(ravi.id)).sealed.on, true);
  await a1.send(ravi.id, `${secret} four`);
  for (const [page, other, mine] of [[r1, anna, "me"], [a1, ravi, "them"]]) {
    assert.deepEqual((await lines(page, other.id)).slice(2), [`${open} two`, `${open} three`, `${mine}: turned encryption on`, `${secret} four`]);
  }
  assert.ok(!(await world.everything()).includes(secret));
});

test("a second device learns every turn of the chat", async () => {
  r2 = await pages.open(ravi);
  await approve(r2, r1);
  await until(async () => { await r2.do(() => { window.dispatchEvent(new Event("online")); }); return !(await lines(r2, anna.id)).some((line) => line.startsWith("(")); }, "the older keys");
  assert.deepEqual(await lines(r2, anna.id), await lines(r1, anna.id));
  assert.equal((await r2.chat(anna.id)).sealed.on, true);
});

test("the server's word alone does not turn it off, and neither does an old word said again", async () => {
  const old = (await world.call(ravi, "GET", `/bootstrap?userId=${ravi.id}`)).body.chats.find((chat) => chat.id === anna.id).sealed.offs[0];
  assert.ok(old.sealed.ciphertext);
  for (const offs of [[], [{ ...old, id: old.id + 900 }]]) {
    await r1.do((page, offs) => page.tamper((url, value) => {
      for (const chat of value.chats ?? []) if (chat.sealed) {
        const mark = Math.max(...chat.messages.map((message) => message.id)) + 1;
        chat.sealed = { ...chat.sealed, on: false, off: true, marks: [...chat.sealed.marks, offs[0]?.id ?? mark], offs: [...chat.sealed.offs, ...offs] };
      }
      return value;
    }), offs);
    assert.equal((await r1.chat(anna.id, 3)).sealed.on, true);
    await r1.send(anna.id, `${secret} still sealed`);
    await r1.do((page) => page.tamper(null));
    assert.equal((await last(a1, ravi.id)).text, `${secret} still sealed`);
  }
  assert.ok(!(await world.everything()).includes(secret));
});

test("the page is loaded again while it is off: it stays off, and a call goes plain", async () => {
  await turn(a1, ravi.id, false);
  await r1.chat(anna.id);
  await r1.do((page) => page.reload());
  await r1.read();
  assert.equal((await r1.chat(anna.id)).sealed.on, false);
  assert.equal(await r1.do(({ app }, id) => app.api.sealSignal(id, "call-1", { type: "offer" }), anna.id), null);
  await r1.send(anna.id, `${open} after loading`);
  assert.equal((await last(a1, ravi.id)).text, `${open} after loading`);
});

test("asked for before the other one has opened INChat: it says who is missing, and later it turns on", async () => {
  const kiran = await pages.person("kiran");
  await world.connect(anna, kiran);
  await a1.read();
  assert.deepEqual((({ on, ready }) => [on, ready])((await a1.chat(kiran.id)).sealed), [false, false]);
  await assert.rejects(turn(a1, kiran.id, true), { code: "no-devices" });
  const k1 = await pages.open(kiran);
  await k1.read();
  // The list on this device still says "not ready"; the tap asks again and does not wait for the next one.
  await turn(a1, kiran.id, true);
  assert.equal((await a1.chat(kiran.id)).sealed.on, true);
  await a1.send(kiran.id, `${secret} for kiran`);
  assert.equal((await last(k1, anna.id)).text, `${secret} for kiran`);
  assert.ok(!(await world.everything()).includes(secret));
});

test("the server: nobody turns a chat on again by accident, and only the owner decides for a group", async () => {
  const [device] = [await world.device("anna", "older-app")];
  assert.equal((await world.call(device, "POST", "/e2ee/chats", { chatId: ravi.id })).body.code, "turned_off", "an older app that opens the chat");
  await world.connect(ravi, meena);
  const m1 = await pages.open(meena);
  group = (await a1.do(({ app, state }, members) => app.api.createGroup(state.me, "Trip", members), [ravi.id, meena.id])).id;
  await a1.read(); await a1.send(group, `${secret} for all`);
  await m1.chat(group);
  await assert.rejects(turn(m1, group, false), /Only the owner/);
  await turn(a1, group, false);
  assert.equal((await m1.chat(group)).sealed.on, false);
  await m1.send(group, `${open} to all`);
  assert.equal((await last(r1, group)).text, `${open} to all`);
});
