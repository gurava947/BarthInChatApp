// The first message after the page is loaded again, in a chat that is ready for encryption: it never goes out plain.
// Two ways it did: the chats kept on the device were read after the server's answer and put back an old "not ready",
// and a message that waited in the outbox went before the chats were read at all.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startPages } from "./helpers/pages.mjs";

const phrase = "papaya-ladder-9083";
let pages, world, anna, ravi, meena, a1;
before(async () => {
  pages = await startPages();
  world = pages.world;
  [anna, ravi, meena] = [await pages.person("anna"), await pages.person("ravi"), await pages.person("meena")];
  await world.connect(anna, ravi);
  await world.connect(anna, meena);
  a1 = await pages.open(anna);
});
after(() => pages?.stop());

/** What the server holds of the last message from Anna to this person. */
const lastFromAnna = async (who) => {
  const { body } = await world.call(who, "GET", `/bootstrap?userId=${encodeURIComponent(who.id)}`);
  return body.chats.find((chat) => chat.id === anna.id).messages.at(-1);
};

test("an old kept answer read after the server's answer does not make a ready chat send plain", async () => {
  // Kept on the device while Ravi had no keys yet: "not ready".
  const kept = await a1.do(async ({ app, state }) => {
    const answer = await fetch(`${location.origin}/api/bootstrap?userId=${encodeURIComponent(state.me)}`, { headers: await app.authorizationHeaders() });
    return answer.json();
  });
  assert.equal(kept.chats.find((chat) => chat.id === ravi.id).sealed?.ready, false);
  await pages.open(ravi);
  await a1.do(async (page, kept) => {
    await page.reload();
    globalThis.caches = { open: async () => ({ match: async () => new Response(JSON.stringify(kept), { headers: { "x-inchat-saved": String(Date.now()) } }), put: async () => undefined }) };
  }, kept);
  const text = `${phrase} first after reload`;
  await a1.do(async ({ app, state }, chatId, text) => {
    // The server answers first; the kept chats come from the device a moment later.
    await app.api.bootstrap(state.me);
    await app.api.keptBootstrap(state.me);
    for (let tries = 0; app.sealingNow().now().status.state === "starting" && tries < 400; tries += 1) await new Promise((resolve) => setTimeout(resolve, 25));
    await app.api.sendMessage(state.me, chatId, text);
    delete globalThis.caches;
  }, ravi.id, text);
  const message = await lastFromAnna(ravi);
  assert.equal(message.kind, "encrypted");
  assert.ok(!(await world.everything()).includes(text));
});

test("a message sent before the chats are read waits to learn that the chat is ready", async () => {
  await pages.open(meena);
  await a1.do((page) => page.reload());
  const text = `${phrase} from the outbox`;
  await a1.do(async ({ app, state }, chatId, text) => {
    // As the outbox does when it wakes: the message goes while the chats are still on their way.
    const sent = app.api.sendMessage(state.me, chatId, text);
    const read = app.api.bootstrap(state.me);
    await Promise.all([sent, read]);
  }, meena.id, text);
  const message = await lastFromAnna(meena);
  assert.equal(message.kind, "encrypted");
  assert.ok(!(await world.everything()).includes(text));
});
