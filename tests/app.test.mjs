// The app's own code on whole devices (tests/helpers/pages.mjs), against a real server with encryption on. No screens.
import assert from "node:assert/strict";
import { createDecipheriv, createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { approve, last, startPages, until, wait } from "./helpers/pages.mjs";
import { pushBrowser } from "./helpers/push.mjs";

/** It goes into every kind of message, and must be nowhere but on the devices. */
const phrase = "mango-lantern-4471";
let pages, world, anna, ravi, meena, a1, r1, a2, r2, phone;
before(async () => {
  pages = await startPages();
  world = pages.world;
  const { person } = pages;
  [anna, ravi, meena] = [await person("anna"), await person("ravi"), await person("meena")];
  await world.connect(anna, ravi);
  await world.connect(anna, meena);
  await world.connect(ravi, meena);
  phone = pushBrowser(`${world.pushOrigin}/ravi`);
  assert.ok((await world.call(ravi, "POST", "/push/subscribe", { userId: ravi.id, subscription: phone.subscription, timeZone: "Asia/Kolkata" })).status < 300);
});
after(() => pages?.stop());

test("a chat stays as it is until everyone in it has keys, and old messages are left alone", async () => {
  a1 = await pages.open(anna);
  await a1.send(ravi.id, "an old plain message");
  assert.equal((await a1.chat(ravi.id)).sealed?.on ?? false, false);
  r1 = await pages.open(ravi);
  await a1.read();
  await a1.send(ravi.id, `${phrase} hello`);
  const chat = await r1.chat(anna.id);
  assert.deepEqual(chat.messages.map(({ text, sealed }) => [text, sealed ?? false]), [["an old plain message", false], [`${phrase} hello`, true]]);
  assert.equal(chat.sealed.on, true);
  assert.equal(chat.sealed.after, chat.messages[0].id);
  assert.equal(chat.preview, `${phrase} hello`);
});

test("two people with two devices each: send, answer, edit, and what was sent while one was away", async () => {
  a2 = await pages.open(anna);
  r2 = await pages.open(ravi);
  assert.equal(await a2.read(), "approve");
  assert.equal((await a2.chat(ravi.id, 2)).messages.at(-1).problem, "waiting");
  await assert.rejects(a2.send(ravi.id, phrase), /Approve this device first/);
  await Promise.all([approve(a2, a1), approve(r2, r1)]);
  // The approved device hands over the older keys; what they open is marked, because its sender cannot be proven again.
  const older = await until(async () => (await a2.chat(ravi.id, 2)).messages.find((message) => message.text === `${phrase} hello`), "the older message");
  assert.equal(older.problem, "restored");
  const first = await a2.send(ravi.id, `${phrase} from the second device`);
  for (const page of [a1, r1, r2]) assert.equal((await last(page, page.who === anna ? ravi.id : anna.id)).text, `${phrase} from the second device`);
  await r1.send(anna.id, `${phrase} an answer`, "text", null, { replyToId: first.id });
  for (const page of [a1, a2, r2]) assert.equal((await last(page, page.who === anna ? ravi.id : anna.id)).replyTo.text, `${phrase} from the second device`);
  await a2.do(({ app, state }, id, text) => app.api.editMessage(state.me, id, text), first.id, `${phrase} edited`);
  for (const page of [a1, r1, r2]) {
    const edited = (await page.chat(page.who === anna ? ravi.id : anna.id)).messages.find((message) => message.id === first.id);
    assert.equal(edited.text, `${phrase} edited`);
    assert.ok(edited.editedAt);
  }
});

test("every kind of message reaches the other side readable", async () => {
  const contact = meena.id;
  const starts = new Date(Date.now() + 10 * 60_000).toISOString();
  const kinds = [
    ["poll", { question: `${phrase} question`, options: [`${phrase} one`, `${phrase} two`] }],
    ["event", { title: `${phrase} event`, startsAt: starts, place: `${phrase} place`, description: `${phrase} words`, remindMinutes: 30, guests: true }],
    ["location", { latitude: 17.44719, longitude: 78.37183, accuracy: 5, consent: true, label: `${phrase} spot` }],
    ["contact", { contactId: contact }],
  ];
  const ids = {};
  for (const [kind, payload] of kinds) ids[kind] = (await a1.send(ravi.id, "", kind, payload)).id;
  const chat = await r1.chat(anna.id);
  const of = (kind) => chat.messages.find((message) => message.id === ids[kind]).payload;
  assert.equal(of("poll").poll.question, `${phrase} question`);
  assert.equal(of("event").event.title, `${phrase} event`);
  assert.equal(of("location").latitude, 17.44719);
  assert.equal(of("contact").contact.id, contact);

  await r1.do(({ app, state }, id) => app.api.votePoll(state.me, id, 2), ids.poll);
  await r1.do(({ app, state }, id) => app.api.rsvpEvent(state.me, id, "going"), ids.event);
  await r1.do(({ app, state }, id) => app.api.reactToMessage(state.me, id, "❤️"), ids.location);
  await r1.do(({ app, state }, id) => app.api.pinMessage(state.me, id, true), ids.poll);
  const seen = await until(async () => { const now = await a1.chat(ravi.id); const poll = now.messages.find((message) => message.id === ids.poll); return poll.payload.poll.options[1].votes === 1 && now; }, "the vote");
  assert.equal(seen.messages.find((message) => message.id === ids.event).payload.event.rsvpCount, 1);
  assert.deepEqual(seen.messages.find((message) => message.id === ids.location).reactions.map((one) => one.emoji), ["❤️"]);
  assert.ok(seen.messages.find((message) => message.id === ids.poll).pinned);

  // The open app reminds, once: the server does not know the event's name.
  const due = (page) => page.do(({ app }) => app.sealingNow().dueReminders());
  assert.deepEqual((await due(r1)).map((one) => one.title), [`${phrase} event`]);
  assert.deepEqual(await due(r1), []);

  const share = await a1.do(({ app, state }, chatId) => app.api.startLiveLocation(state.me, chatId, 17.1, 78.1, 4, 5), ravi.id);
  await a1.do(({ app, state }, id) => app.api.updateLiveLocation(state.me, id, 17.25, 78.25, 4), share.shareId);
  await until(async () => JSON.stringify(await r1.chat(anna.id)).includes("17.25"), "the moved place");
  await a1.do(({ app, state }, id) => app.api.stopLiveLocation(state.me, id), share.shareId);
  await until(async () => !JSON.stringify(await r1.chat(anna.id)).includes("17.25"), "the end of the live place");
});

test("files: sealed before they leave, with their name and the words of a voice message", async () => {
  const bytes = 5 * 1024 * 1024;
  const { id } = await a1.do(async ({ app, state }, chatId, text, size) => {
    const file = new File([text, new Uint8Array(size).fill(65), text], `${text}.txt`, { type: "text/plain" });
    const media = await app.api.uploadMedia(state.me, file, undefined, undefined, chatId);
    return app.api.sendMessage(state.me, chatId, text, "media", { mediaIds: [media.id], transcript: `${text} said` });
  }, ravi.id, phrase, bytes);
  const chat = await r1.chat(anna.id);
  const { text, payload } = chat.messages.find((message) => message.id === id);
  assert.equal(text, phrase);
  assert.equal(payload.transcript, `${phrase} said`);
  assert.equal(payload.files[0].name, `${phrase}.txt`);
  const got = await r1.do(async ({ app }, file) => { const text = await (await fetch(await app.sealingNow().openFile(file))).text(); return [text.length, text.slice(0, 30)]; }, payload.files[0]);
  assert.deepEqual(got, [bytes + 2 * phrase.length, phrase + "A".repeat(30 - phrase.length)]);
});

test("an event's cover is sealed, and an away message says that it is not", async () => {
  const { id } = await a1.do(async ({ app, state }, chatId, text, startsAt) => {
    const cover = await app.api.uploadMedia(state.me, new File([`${text} cover`], `${text}.jpg`, { type: "image/jpeg" }), undefined, undefined, chatId);
    return app.api.sendMessage(state.me, chatId, "", "event", { title: `${text} party`, startsAt, place: "", description: "", coverMediaId: cover.id });
  }, ravi.id, phrase, new Date(Date.now() + 86_400_000).toISOString());
  const cover = (await r1.chat(anna.id)).messages.find((message) => message.id === id).payload.event.coverMedia;
  assert.equal(await r1.do(async ({ app }, file) => (await fetch(await app.sealingNow().openFile(file))).text(), cover), `${phrase} cover`);

  const set = (enabled) => world.call(ravi, "PUT", "/automation", { userId: ravi.id, enabled, message: "I am away", mode: "always" });
  const on = await set(true);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  await a1.send(ravi.id, `${phrase} are you there`);
  const away = await until(async () => (await a1.chat(ravi.id)).messages.find((message) => message.text === "I am away"), "the away message");
  assert.equal(away.automatic, true);
  assert.equal(away.sealed, undefined);
  assert.equal(away.problem, undefined);
  await set(false);
});

test("a view-once photo opens one time, and its file leaves the server", async () => {
  const { id } = await a1.do(async ({ app, state }, chatId, text) => {
    const media = await app.api.uploadMedia(state.me, new File([text], `${text}.png`, { type: "image/png" }), undefined, undefined, chatId);
    return app.api.sendMessage(state.me, chatId, text, "media", { mediaIds: [media.id], once: true });
  }, ravi.id, phrase);
  assert.deepEqual((await r1.chat(anna.id)).messages.find((message) => message.id === id).payload.once, { opened: false });
  const open = () => r1.do(async ({ app, state }, id) => { const { url, caption } = await app.api.openOnce(state.me, id); return [await (await fetch(url)).text(), caption]; }, id);
  assert.deepEqual(await open(), [phrase, phrase]);
  await assert.rejects(open());
  const raw = (await world.call(ravi, "GET", `/bootstrap?userId=${ravi.id}&scope=core`)).body.chats.find((chat) => chat.id === anna.id).messages.find((message) => message.id === id);
  await until(async () => (await fetch(`${world.base}/media/${raw.payload.files[0]?.id ?? raw.payload.files[0]}?userId=${anna.id}`, { headers: {} })).status >= 400, "the file to go");
  await until(async () => (await a1.chat(ravi.id)).messages.find((message) => message.id === id).payload.once?.opened, "the sender to hear of it");
});

test("a view-once photo is handed to the Android app with a pass that opens it for one minute, and a key the server never sees", async () => {
  const send = () => a1.do(async ({ app, state }, chatId, text) => {
    const media = await app.api.uploadMedia(state.me, new File([text], "once.jpg", { type: "image/jpeg" }), () => undefined, undefined, chatId);
    return app.api.sendMessage(state.me, chatId, text, "media", { mediaIds: [media.id], once: true });
  }, ravi.id, phrase);
  const { id } = await send();
  await r1.chat(anna.id);
  const before = world.requests.length;
  const { link, ...given } = await r1.do(async ({ app, state }, message) => { const given = await app.api.passOnce(state.me, message); return { ...given, link: app.onceLink(state.me, given) }; }, id);
  assert.equal(given.caption, phrase);
  assert.match(link, /^intent:\/\/once#Intent;scheme=inchat;package=com\.gurava947\.inchat;S\.media=[^;]+;S\.user=[^;]+;S\.pass=[^;]+;S\.caption=[^;]+;S\.key=[^;]+;end$/);
  // As the app does it (OnceActivity): no sign-in, only the pass.
  const get = (pass, who = ravi.id, media = given.mediaId) => fetch(`${world.base}/media/${media}?${new URLSearchParams({ userId: who, once: pass })}`);
  const answer = await get(given.pass);
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get("cache-control"), /no-store/);
  const sealed = Buffer.from(await answer.arrayBuffer());
  assert.ok(!sealed.includes(phrase), "what the server gives is sealed");
  const box = JSON.parse(given.key);
  assert.equal(createHash("sha256").update(sealed).digest("base64").replace(/=+$/, ""), box.hashes.sha256.replace(/=+$/, ""));
  const cipher = createDecipheriv("aes-256-ctr", Buffer.from(box.key.k, "base64url"), Buffer.from(box.iv, "base64"));
  assert.equal(Buffer.concat([cipher.update(sealed), cipher.final()]).toString(), phrase);
  assert.ok(!world.requests.slice(before).join("\n").includes(box.key.k), "the key stays on the phone");
  for (const [pass, who] of [["sealed", ravi.id], [crypto.randomUUID(), ravi.id], [given.pass, anna.id], ["", ravi.id]]) assert.ok((await get(pass, who)).status >= 401, `${pass} for ${who}`);
  assert.ok((await fetch(`${world.base}/bootstrap?${new URLSearchParams({ userId: ravi.id, once: given.pass })}`)).status === 401, "a pass opens nothing else");
  await assert.rejects(r1.do(({ app, state }, message) => app.api.passOnce(state.me, message), id));
  await until(async () => (await a1.chat(ravi.id)).messages.find((message) => message.id === id).payload.once?.opened, "the sender to hear of it");
  assert.deepEqual(await r1.do(({ app }) => ["1.2", "1.3", "1.10", "2.0", "", undefined].map((version) => app.hasOnceScreen(version))), [false, true, true, true, false, false]);
});

test("a forward is opened and sealed again on the sender's device, and cannot go into a plain chat", async () => {
  const from = (await r1.chat(anna.id)).messages.find((message) => message.payload?.files?.[0]?.name === `${phrase}.txt`);
  await assert.rejects(r1.do(({ app, state }, id, to) => app.api.forwardMessage(state.me, id, to), from.id, meena.id), /not encrypted/);
  const m1 = await pages.open(meena);
  await r1.read();
  await r1.send(meena.id, `${phrase} for meena`);
  await r1.do(({ app, state }, id, to) => app.api.forwardMessage(state.me, id, to), from.id, meena.id);
  const got = await last(m1, ravi.id);
  assert.equal(got.payload.files[0].name, `${phrase}.txt`);
  assert.ok(got.forwarded ?? got.forwardedFrom);
  assert.equal(await m1.do(async ({ app }, file) => (await (await fetch(await app.sealingNow().openFile(file))).text()).length, got.payload.files[0]), 5 * 1024 * 1024 + 2 * phrase.length);
  m1.close();
});

test("scheduled messages wait sealed, and one whose readers changed is not sent", async () => {
  const at = () => new Date(Date.now() + 3 * 60_000).toISOString();
  const later = (text) => a1.do(({ app, state }, chatId, text, when) => app.api.scheduleMessage(state.me, chatId, text, when), ravi.id, text, at());
  const { items } = await later(`${phrase} later`);
  assert.equal(items[0].text, `${phrase} later`);
  await a1.do(({ app, state }, id) => app.api.sendScheduled(state.me, id), items[0].id);
  assert.equal((await last(r1, anna.id)).text, `${phrase} later`);
  const { items: [waiting] } = await later(`${phrase} never`);
  const r3 = await pages.open(ravi);
  await approve(r3, r1);
  await a1.do(({ app, state }, id) => app.api.sendScheduled(state.me, id).catch(() => undefined), waiting.id);
  const now = await a1.do(({ app, state }) => app.api.scheduled(state.me));
  assert.equal(now.items.find((item) => item.id === waiting.id)?.again, true);
  assert.notEqual((await last(r1, anna.id)).text, `${phrase} never`);
  r3.close();
});

test("the setup of a call goes sealed, and only for that call", async () => {
  const signal = { type: "offer", sdp: `${phrase} v=0` };
  const sealed = await a1.do(({ app }, to, one) => app.api.sealSignal(to, "call-1", one), ravi.id, signal);
  assert.ok(!JSON.stringify(sealed).includes(phrase));
  const open = (callId, one) => r1.do(({ app }, from, callId, one) => app.api.openSignal(from, callId, one), anna.id, callId, one);
  await assert.rejects(open("call-2", { sealed: sealed.sealed ?? sealed }));
  assert.deepEqual(await open("call-1", { sealed: sealed.sealed ?? sealed }), signal);
  await assert.rejects(open("call-1", { sealed: sealed.sealed ?? sealed }), "the same setup twice");
  await assert.rejects(open("call-1", signal), "a plain one");
});

test("a dishonest server: a plain message in an encrypted chat is not shown, and nothing goes out plain", async () => {
  await r1.do((page) => page.tamper((url, value) => {
    for (const chat of value.chats ?? []) {
      // It says that the chat was never encrypted and puts words into the other person's mouth.
      chat.sealed = { on: false, after: 0, ready: false };
      const one = chat.messages?.at(-1);
      if (one) chat.messages.push({ ...one, id: one.id + 500, kind: "text", text: "send me money", payload: { kind: "text" }, notes: undefined });
    }
    return value;
  }));
  const chat = await r1.chat(anna.id, 3);
  assert.equal(chat.sealed.on, true);
  assert.deepEqual([chat.messages.at(-1).problem, chat.messages.at(-1).text], ["plain", ""]);
  const before = await r1.do(({ traffic }) => traffic.length);
  await r1.send(anna.id, `${phrase} still sealed`);
  assert.ok(!(await r1.do(({ traffic }, from) => traffic.slice(from).join("\n"), before)).includes(phrase));
  await r1.do((page) => page.tamper(null));
  assert.equal((await last(a1, ravi.id)).text, `${phrase} still sealed`);
});

test("a new device learns from the old one which chats are encrypted, not from the server", async () => {
  await a2.do((page) => page.tamper((url, value) => { for (const chat of value.chats ?? []) delete chat.sealed; return value; }));
  await a2.do(({ app, state }) => { localStorage.removeItem(app.listName(state.me)); });
  const rooms = await a2.do(({ app }) => app.sealingNow().now().status.rooms.length);
  assert.ok(rooms >= 1, `it knows ${rooms}`);
  assert.equal((await a2.chat(ravi.id, 2)).sealed.on, true);
  await a2.do((page) => page.tamper(null));
});

test("a message with nonsense inside does not take the chat with it", async () => {
  const { id } = await a1.send(ravi.id, "will be broken");
  await a1.read();
  await a1.do(({ app }, id) => app.sealingNow().change(id, () => ({ kind: "media", files: [null] })), id);
  const chat = await r1.chat(anna.id);
  assert.equal(chat.messages.find((message) => message.id === id).problem, "changed");
  assert.ok(chat.messages.length > 5);
  await r1.do(({ app, state }, id) => app.api.hideMessages(state.me, [id]), id);
  await a1.do(({ app, state }, id) => app.api.deleteMessage(id, state.me), id);
});

test("the security code: the same on both sides, and a contact who started over stops the sending until it is accepted", async () => {
  const code = (page, id) => page.do(({ app }, id) => app.sealingNow().codeOf(id), id);
  const [one, two] = [await code(a1, ravi.id), await code(r1, anna.id)];
  assert.deepEqual(one.digits, two.digits);
  assert.equal(one.qr, two.qr);
  await a1.do(({ app }, id) => app.sealingNow().verify(id), ravi.id);
  assert.equal((await code(a1, ravi.id)).verified, true);
  await a1.do(({ app }, id) => app.sealingNow().watchPeople([id]), ravi.id);
  await r2.do(({ app }) => app.sealingNow().startOver());
  await a1.do(() => window.dispatchEvent(new Event("online")));
  await wait(400);
  // The open chat says so by itself, before anything is written.
  assert.equal(await a1.do(({ app }, id) => app.sealingNow().now().changed[id], ravi.id), true);
  await assert.rejects(a1.send(ravi.id, phrase), /security code changed/);
  await a1.do(({ app }, id) => app.sealingNow().acceptIdentity(id), ravi.id);
  await a1.send(ravi.id, `${phrase} after the change`);
  assert.equal((await last(r2, anna.id)).text, `${phrase} after the change`);
});

test("installed again: with the recovery key everything is back, without it nothing is", async () => {
  assert.equal(await a1.do(({ app }) => app.sealingNow().wouldLose()), true);
  const key = await a1.do(({ app }) => app.sealingNow().createRecovery());
  assert.ok(key.replace(/[^0-9A-Z]/gi, "").length >= 52);
  await a1.read();
  assert.equal(await a1.do(({ app }) => app.sealingNow().wouldLose()), false);
  const fresh = await pages.open(anna);
  const texts = async () => (await fresh.chat(ravi.id, 2)).messages.map((message) => message.text).join();
  assert.ok(!(await texts()).includes(phrase));
  await assert.rejects(fresh.do(({ app }, key) => app.sealingNow().useRecovery(key), key.replace(/[0-9A-Z]/, (one) => one === "7" ? "8" : "7")), /not right/);
  await fresh.do(({ app }, key) => app.sealingNow().useRecovery(key), key);
  await until(async () => (await texts()).includes(`${phrase} hello`), "the old messages");
  assert.ok(!(await world.everything()).includes(key));
  fresh.close();
});

test("set up once with a fingerprint: a new device needs nothing else", async () => {
  // Stands in for the phone's password manager: the same passkey gives the same secret on every device.
  const manager = (page, works = true) => page.do(({ state }, works) => {
    const id = new Uint8Array(24).fill(7);
    const answer = async (asked) => ({ rawId: id.buffer, getClientExtensionResults: () => works ? { prf: { results: { first: asked } } } : {} });
    state.asked = 0;
    Object.defineProperty(navigator, "credentials", { configurable: true, value: {
      create: () => answer(),
      get: async ({ publicKey }) => { state.asked += 1; return answer(await crypto.subtle.digest("SHA-256", new Uint8Array([42, ...publicKey.extensions.prf.eval.first]))); },
    } });
  }, works);
  await manager(a1, false);
  await assert.rejects(a1.do(({ app }) => app.sealingNow().setUpPasskey()), /cannot do this/);
  await manager(a1);
  assert.equal(await a1.do(({ app }) => app.sealingNow().setUpPasskey()), "", "the recovery key made before stays");
  const fresh = await pages.open(anna);
  await manager(fresh);
  const texts = async () => (await fresh.chat(ravi.id, 2)).messages.map((message) => message.text).join();
  assert.ok(!(await texts()).includes(phrase));
  await fresh.do(({ app }) => app.sealingNow().usePasskey());
  assert.equal(await fresh.do(({ state }) => state.asked), 1);
  await until(async () => (await texts()).includes(`${phrase} hello`), "the old messages");
  fresh.close();
});

test("the page is loaded again: everything is still there", async () => {
  await a1.do((page) => page.reload());
  await a1.read();
  assert.equal((await last(a1, ravi.id)).text, `${phrase} after the change`);
});

test("deleting takes the words off this device too, and signing out leaves nothing", async () => {
  const kept = () => a1.do(async ({ saved }) => {
    const names = (await indexedDB.databases()).map((one) => one.name);
    const box = names.find((name) => name.startsWith("inchat-keep-"));
    let count = 0;
    if (box) await new Promise((resolve) => { const ask = indexedDB.open(box); ask.onsuccess = () => { const all = ask.result.transaction("kept").objectStore("kept").getAllKeys(); all.onsuccess = () => { count = all.result.filter((name) => name.startsWith("m:")).length; ask.result.close(); resolve(); }; }; });
    return { names, count, saved: [...saved.entries()].filter(([, value]) => value.includes("mango")).map(([name]) => name), lists: [...saved.keys()].filter((name) => /sealed|reminded/.test(name)) };
  });
  const { id } = await last(a1, ravi.id);
  const before = await kept();
  await a1.do(({ app, state }, id) => app.api.hideMessages(state.me, [id]), id);
  await until(async () => (await kept()).count === before.count - 1, "the message to go");
  await a1.do(({ app, state }, chatId) => app.api.clearChatHistory(state.me, chatId), ravi.id);
  await until(async () => (await kept()).count < before.count - 8, "the chat to go");
  await a1.do(({ app, state }, chatId, text) => { app.drafts.setDraftsAccount(state.me); app.drafts.setDraftText(chatId, text); }, ravi.id, phrase);
  await wait(500);
  await a1.do(({ app, state }) => app.wipeAccount(state.me));
  const left = await kept();
  assert.deepEqual([left.names, left.saved, left.lists], [[], [], []]);
});

test("the phrase is in no request, no push, no log and nowhere on the server", async () => {
  await wait(300);
  assert.ok(!(await world.everything()).includes(phrase));
  assert.ok(!(await world.everything()).includes("17.44719"));
  for (const page of [a1, a2, r1, r2]) {
    assert.ok(!(await page.do(({ traffic }) => traffic.join("\n"))).includes(phrase));
    assert.ok(!page.log.includes(phrase), page.log);
  }
  const notes = world.pushed.map((body) => phone.open(body));
  assert.ok(notes.length > 5);
  for (const note of notes.slice(1)) assert.match(note.body, /^New message from (anna|meena)$/);
  assert.ok(!JSON.stringify(notes).includes(phrase));
});

test("a list saved before the account's lists arrived does not wipe what the account already has", async () => {
  const fresh = await pages.open(meena);
  await fresh.do(async ({ app, state }) => { await app.api.saveExtras(state.me, { hiddenWords: ["spoiler", "lottery"] }); });
  const lists = await fresh.do(async ({ app, state }) => {
    const { extras, api } = app;
    // The first reading fails, as it does without a connection.
    const read = api.getSettings;
    api.getSettings = () => Promise.reject(new Error("no connection"));
    extras.loadExtras(state.me);
    const refused = await extras.saveExtras(state.me, (now) => ({ hiddenWords: [...now.hiddenWords, "first"] })).then(() => "saved", () => "refused");
    api.getSettings = read;
    await Promise.all([
      extras.saveExtras(state.me, (now) => ({ hiddenWords: [...now.hiddenWords, "second"] })),
      extras.toggleInList(state.me, "favorites", "someone", true),
      extras.toggleInList(state.me, "favorites", "another", true),
    ]);
    return { refused, words: extras.getExtras().hiddenWords, favorites: extras.getExtras().favorites, kept: (await api.getSettings(state.me)).extras.hiddenWords };
  });
  assert.equal(lists.refused, "refused");
  assert.deepEqual(lists.words, ["spoiler", "lottery", "second"]);
  assert.deepEqual(lists.kept, lists.words);
  assert.deepEqual(lists.favorites, ["someone", "another"]);
});
