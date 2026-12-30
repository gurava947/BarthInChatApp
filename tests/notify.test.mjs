// A message's notification on a phone: the only sign of it, with the sender's photo, a reply and "Mark as read".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { runInNewContext } from "node:vm";
import { startWorld } from "./helpers/e2ee.mjs";
import { pushBrowser } from "./helpers/push.mjs";

const worker = readFileSync(new URL("../public/service-worker.js", import.meta.url), "utf8");
const phone = "Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/143 Mobile";
/** The real service worker, on a phone unless said otherwise. A page: { visible, focused, answers: (question) => value }. */
function openWorker({ agent = phone, pages = [], net = async () => new Response("", { status: 404 }) } = {}) {
  const handlers = {}, shown = [], done = [], kept = new Map();
  const clients = pages.map((page, at) => ({
    id: `page-${at}`, url: "https://inchat.test/", focused: Boolean(page.focused), visibilityState: page.visible ? "visible" : "hidden",
    postMessage: (message, ports) => { const answer = page.answers?.(message); if (ports?.[0] && answer !== undefined) ports[0].postMessage(answer); else if (!ports) done.push(message); },
    focus: async () => undefined,
  }));
  const cache = { match: async (key) => kept.get(key)?.clone(), put: async (key, value) => { kept.set(key, value); }, delete: async (key) => kept.delete(key) };
  const self = {
    navigator: { userAgent: agent }, addEventListener: (name, handler) => { handlers[name] = handler; },
    clients: { matchAll: async () => clients, openWindow: async (url) => { done.push(`new window ${url}`); } },
    registration: { getNotifications: async () => [], showNotification: async (title, options) => { shown.push({ title, ...options }); } },
  };
  runInNewContext(worker, { self, URL, Response, AbortSignal, MessageChannel, setTimeout, clearTimeout, crypto, btoa, caches: { open: async () => cache }, fetch: async (url, init) => { done.push([url, init?.body ? JSON.parse(init.body) : undefined]); return net(url, init); } });
  const fire = async (name, event) => { let work; handlers[name]({ ...event, waitUntil: (promise) => { work = promise; } }); await work; };
  return {
    done, kept,
    push: async (note) => { shown.length = 0; await fire("push", { data: { json: () => note } }); return shown; },
    tap: (note, action = "", reply = undefined) => fire("notificationclick", { action, reply, notification: { data: note, close: () => undefined } }),
  };
}

let world, anil, bhavya, browser;
const call = (who, method, path, body, headers) => world.call(who, method, path, body, headers);
async function person(name) {
  const email = `${name}@test.app`;
  const { body } = await call({ email }, "POST", "/login", { name, email });
  return { id: body.user.id, name, email };
}
const say = (from, to, body) => call(from, "POST", "/messages", { senderId: from.id, recipientId: to.id, body, kind: "text" });
const next = async () => { for (let tries = 0; !world.pushed.length && tries < 60; tries += 1) await new Promise((resolve) => setTimeout(resolve, 50)); return browser.open(world.pushed.pop()); };
const chat = async (who, other) => (await call(who, "GET", `/bootstrap?userId=${who.id}&scope=core`)).body.chats.find((item) => item.id === other.id);

before(async () => {
  world = await startWorld({ env: { INCHAT_E2EE: "" } });
  [anil, bhavya] = [await person("Anil"), await person("Bhavya")];
  await world.connect(anil, bhavya);
  browser = pushBrowser(`${world.pushOrigin}/bhavya`);
  assert.ok((await call(bhavya, "POST", "/push/subscribe", { userId: bhavya.id, subscription: browser.subscription, timeZone: "Asia/Kolkata" })).status < 300);
  world.pushed.length = 0;
});
after(() => world?.stop());

test("on a phone the notification comes while INChat is open too, but not for the chat that is being read", async () => {
  await say(anil, bhavya, "hello");
  const note = await next();
  const reading = (id) => ({ visible: true, focused: true, answers: ({ type, chatId }) => type === "inchat:reading" ? chatId === id : undefined });
  assert.equal((await openWorker({ pages: [reading("someone else")] }).push(note)).length, 1, "another chat, or the reels, are on the screen");
  assert.equal((await openWorker({ pages: [reading(anil.id)] }).push(note)).length, 0, "the message itself is on the screen");
  assert.equal((await openWorker({ pages: [{ ...reading(anil.id), visible: false }] }).push(note)).length, 1, "INChat is behind another app");
  assert.equal((await openWorker({ pages: [{ visible: true, focused: true }] }).push(note)).length, 1, "a page that does not answer does not swallow a message");
  assert.equal((await openWorker({ agent: "Windows NT 10.0", pages: [reading("someone else")] }).push(note)).length, 0, "on a computer INChat shows it itself while it is in use");
});

test("the notification has a reply and Mark as read, in the person's language", async () => {
  await say(anil, bhavya, "hello again");
  const [shown] = await openWorker().push(await next());
  assert.deepEqual(Array.from(shown.actions).map(({ action, type, title }) => [action, type, title]), [["reply", "text", "Reply"], ["read", undefined, "Mark as read"]]);
  assert.ok((await call(bhavya, "PUT", "/prefs", { userId: bhavya.id, prefs: { language: "te" } })).status < 300);
  await say(anil, bhavya, "in Telugu");
  const telugu = await next();
  assert.deepEqual(Array.from((await openWorker().push(telugu))[0].actions).map(({ title }) => title), ["రిప్లై", "చదివినట్లు గుర్తించు"]);
  const locked = openWorker();
  locked.kept.set("/lock", new Response(JSON.stringify({ hide: true, locked: true })));
  assert.equal((await locked.push(telugu))[0].actions.length, 0, "behind a passcode nothing can be sent");
});

test("a chat with a lock of its own says only that something came", async () => {
  await say(anil, bhavya, "a surprise for amma");
  const note = await next();
  const phone = openWorker();
  phone.kept.set("/locks", new Response(JSON.stringify({ [bhavya.id]: { chats: [anil.id], all: false } })));
  const [shown] = await phone.push(note);
  assert.doesNotMatch(JSON.stringify([shown.title, shown.body]), /surprise|Anil/i);
  assert.equal(shown.actions.length, 0);
  assert.equal(shown.icon, "/icon-192.png");
  const other = openWorker();
  other.kept.set("/locks", new Response(JSON.stringify({ [bhavya.id]: { chats: ["someone"], all: false } })));
  assert.match(JSON.stringify([(await other.push(note))[0].title, (await other.push(note))[0].body]), /surprise/);
});

test("a reply from the notification reaches the chat, and Mark as read marks it", async () => {
  await say(anil, bhavya, "are you coming?");
  const note = await next();
  assert.ok((await chat(bhavya, anil)).unread > 0);
  const net = async (url, init) => fetch(`${world.base}${url.replace("/api", "")}`, init);
  const phoneNow = openWorker({ net });
  await phoneNow.tap(note, "reply", "  yes, in ten minutes ");
  assert.equal((await chat(anil, bhavya)).messages.at(-1).text, "yes, in ten minutes");
  assert.equal((await chat(bhavya, anil)).unread, 0, "who answers has read it");
  assert.ok(!phoneNow.done.some((item) => String(item).startsWith("new window")), "INChat stays closed");

  await say(anil, bhavya, "good");
  await openWorker({ net }).tap(await next(), "read");
  assert.equal((await chat(bhavya, anil)).unread, 0);
});

test("the buttons work for that message and that person only", async () => {
  await say(anil, bhavya, "one more");
  const { userId, chatId, messageId, device, token } = await next();
  const send = (path, change) => call({ email: "nobody@test.app" }, "POST", path, { userId, chatId, messageId, device, token, text: "x", id: crypto.randomUUID(), ...change }, { Authorization: "" });
  for (const change of [{ token: "x" }, { chatId: "someone" }, { userId: anil.id }, { messageId: messageId - 1 }, { device: "other" }]) {
    assert.equal((await send("/push/reply", change)).status, 403, JSON.stringify(change));
    assert.equal((await send("/push/read", change)).status, 403, JSON.stringify(change));
  }
  assert.equal((await send("/push/reply", { text: "" })).status, 400);
  const id = crypto.randomUUID();
  for (let twice = 0; twice < 2; twice += 1) assert.ok((await send("/push/reply", { id, text: "only once" })).status < 300);
  assert.equal((await chat(anil, bhavya)).messages.filter((message) => message.text === "only once").length, 1);
});

test("an open INChat sends the reply itself; an encrypted chat never goes past it", async () => {
  const note = { kind: "messages", chatId: "anil", messageId: 5, userId: "b", token: "t", url: "/?chat=anil", sealed: true };
  const asked = [];
  const open = openWorker({ pages: [{ visible: false, answers: (question) => { asked.push(question); return true; } }] });
  await open.tap(note, "reply", "hi");
  assert.deepEqual([asked[0].type, asked[0].chatId, asked[0].text], ["inchat:reply", "anil", "hi"]);
  assert.equal(open.done.length, 0, "nothing went to the server");

  const closed = openWorker();
  await closed.tap(note, "reply", "secret words");
  assert.deepEqual(closed.done, ["new window /?chat=anil&reply=1"], "the words are neither sent openly nor put in the address");
  assert.equal(JSON.parse(await closed.kept.get("/reply").text()).text, "secret words");
});

test("the sender's photo stands in the notification, as far as they allow it", async () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const { body: { media } } = await call(anil, "POST", "/media", png, { "Content-Type": "image/png", "X-User-Id": anil.id, "X-File-Name": "me.png" });
  assert.ok((await call(anil, "PUT", "/profile", { userId: anil.id, avatarMediaId: media.id })).status < 300);
  await say(anil, bhavya, "with a photo");
  const note = await next();
  assert.match(note.face, new RegExp(`^/api/media/${media.id}\\?`));
  const [shown] = await openWorker({ net: async () => new Response(png, { headers: { "Content-Type": "image/png" } }) }).push(note);
  assert.match(shown.icon, /^data:image\/png;base64,/);
  assert.equal((await openWorker().push(note))[0].icon, "/icon-192.png", "INChat's own picture when the photo cannot be had");
  assert.ok((await call(anil, "PUT", "/settings", { userId: anil.id, privacy: { who: { photo: { to: "nobody", always: [], never: [] } } } })).status < 300);
  await say(anil, bhavya, "without a photo");
  assert.equal((await next()).face, undefined);
});
