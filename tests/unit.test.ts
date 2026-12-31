// The parts of the app that only calculate: npm test runs them in a second, without a browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { firstRung, ladder, nextPlace, savingRung, soundOnly, type Place, type Reading } from "../src/services/callLadder.ts";
import { readContacts } from "../src/utils/contactList.ts";
import { historyKinds, historyOf, type HistoryKind } from "../src/utils/history.ts";
import type { FeedPost } from "../src/types/index.ts";
import { fit, pictureLimits, pinched, restingPlace, springStep, wholeScreen, widest } from "../src/utils/floating.ts";
import { keepOlder, keepSame } from "../src/utils/keepSame.ts";
import { withOlderPosts } from "../src/utils/olderPosts.ts";
import { dueNow } from "../src/utils/expiry.ts";
import { dateText, dayAndTime, listTime } from "../src/utils/listTime.ts";
import { formatLastActive, withPresence } from "../src/utils/presence.ts";
import { isProblem, shortText, speakShortly } from "../src/utils/shortText.ts";
import { menuPlace } from "../src/utils/menuPlace.ts";
import { alertPlan } from "../src/utils/messageAlert.ts";
import { kindNames, kindWords, looksLikeKindWords, personName } from "../src/utils/kindWords.ts";
import { lockTap, maySwitch, waitsForOthers } from "../src/utils/sealLock.ts";
import { buildTimeline, firstSealed, indexAt, plainBefore, sealPlace } from "../src/utils/timeline.ts";
import { undoQueue, type Waiting } from "../src/utils/undoQueue.ts";
import { authenticatorApps } from "../src/utils/authenticatorApps.ts";
import { mayIn, mayWrite, maySendFiles } from "../src/utils/groupRights.ts";
import { isOn, joinMarks, marksIn, sealedAt } from "../src/e2ee/marks.ts";
import { bigEmoji, moveOf } from "../src/utils/bigEmoji.ts";
import { brightnessOf, pickWall } from "../src/utils/pickWall.ts";
import { chooseHeight, lighter, speedOf } from "../src/utils/videoChoice.ts";
import { nextCount } from "../src/utils/inSteps.ts";

test("keepSame gives back the old objects where nothing changed", () => {
  const before = { user: { id: "me" }, chats: [{ id: "a", messages: [{ id: 1, text: "hi" }, { id: 2, text: "ok" }] }, { id: "b", messages: [{ id: 3, text: "yo" }] }] };
  assert.equal(keepSame(before, structuredClone(before)), before);
  const after = structuredClone(before);
  after.chats[0].messages.push({ id: 4, text: "new" });
  const next = keepSame(before, after);
  assert.deepEqual(next, after);
  assert.equal(next.chats[1], before.chats[1], "the other chat is untouched");
  assert.equal(next.chats[0].messages[1], before.chats[0].messages[1], "older messages are untouched");
  assert.notEqual(next.chats[0], before.chats[0]);
});
test("keepSame follows items that moved, and notices removed keys", () => {
  const before = [{ id: "a", n: 1 }, { id: "b", n: 2 }];
  const next = keepSame(before, [{ id: "b", n: 2 }, { id: "a", n: 1 }]);
  assert.equal(next[0], before[1]);
  assert.notEqual(next, before);
  assert.deepEqual(keepSame<object>({ id: 1, draft: "x" }, { id: 1 }), { id: 1 });
  assert.deepEqual(keepSame<unknown>({ list: [1, 2] }, { list: null }), { list: null });
});
test("keepOlder keeps pages in front of a refresh only when they touch", () => {
  const rows = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => ({ id: from + index }));
  assert.deepEqual(keepOlder(rows(1, 50), rows(31, 51), true), rows(1, 51));
  assert.deepEqual(keepOlder(rows(1, 20), rows(31, 51), true), rows(31, 51), "a gap is not papered over");
  assert.deepEqual(keepOlder(rows(1, 50), rows(31, 50), false), rows(31, 50), "nothing older exists any more");
  assert.deepEqual(keepOlder(rows(1, 5), [], true), []);
});

test("the timeline merges calls into messages, and groups runs", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 6, minute)).toISOString();
  const message = (id: number, minute: number, author = "me") => ({ id, author, kind: "text", createdAt: at(minute) });
  const items = buildTimeline([message(1, 0), message(2, 2), message(3, 4, "them"), message(4, 30, "them")], [{ id: 9, createdAt: at(3), endedAt: at(10) }]);
  // A call is one line, where it was made, also after it has ended.
  assert.deepEqual(items.map((item) => item.key), ["message-1", "message-2", "call-9", "message-3", "message-4"]);
  assert.deepEqual([items[0].starts, items[0].ends, items[1].starts, items[1].ends], [true, false, false, true]);
  assert.equal(items.filter((item) => item.newDay).length, 1);
  assert.equal(indexAt(items, Date.parse(at(4))), 3);
  assert.equal(indexAt(items, 0), 0);
  assert.equal(indexAt(items, Infinity), items.length);
  // Messages that arrive out of order are still put in order.
  assert.deepEqual(buildTimeline([message(2, 5), message(1, 1)], []).map((item) => item.key), ["message-1", "message-2"]);
});

test("the line of an encrypted chat stands where it turned encrypted, above the calls made after", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 10, minute)).toISOString();
  const message = (id: number, minute: number) => ({ id, author: "me", kind: "text", createdAt: at(minute) });
  const call = (id: number, from: number, to: number) => ({ id, createdAt: at(from), endedAt: at(to) });
  const below = (messages: ReturnType<typeof message>[], calls: ReturnType<typeof call>[], after: number, since?: string) => firstSealed(buildTimeline(messages, calls), after, since);
  // A call turned encryption on at minute 6: the call before stays above, that call and the later one go below.
  assert.equal(below([message(1, 0)], [call(7, 2, 3), call(8, 5, 9), call(9, 20, 21)], 1, at(6)), "call-8");
  // The first encrypted message turned it on.
  assert.equal(below([message(1, 0), message(2, 8)], [call(7, 2, 3)], 1, at(8)), "message-2");
  // A message from before never ends up below the line, also when a long call spans it.
  assert.equal(below([message(1, 0), message(2, 4)], [call(7, 2, 30)], 2, at(10)), "");
  // Without the time, as before: above the first newer message.
  assert.equal(below([message(1, 0), message(2, 8)], [call(7, 9, 9)], 1), "message-2");
  assert.equal(below([message(1, 0)], [call(7, 2, 3)], 1, at(6)), "");
});

test("an encrypted chat says so once, and never while it is off", () => {
  assert.equal(sealPlace({ on: true, after: 0 }), "start", "encrypted from the first message");
  assert.equal(sealPlace({ on: true, after: 12 }), "line", "where it turned encrypted");
  assert.equal(sealPlace({ on: false, off: true, after: 12 }), "");
  assert.equal(sealPlace({ on: false, after: 0 }), "");
  assert.equal(sealPlace(undefined), "");
  // The code page tells that the server could read a part of the chat.
  assert.equal(plainBefore({ on: true, after: 0 }), false);
  assert.equal(plainBefore({ on: true, after: 12 }), true);
  assert.equal(plainBefore({ on: true, after: 0, offs: [{}] }), true, "it was off for a while");
  assert.equal(plainBefore(undefined), false);
});

test("one tap on the open lock turns encryption on; the closed lock opens the small box", () => {
  const pair = (sealed: object) => ({ sealed: { after: 0, ready: true, ...sealed } }) as Parameters<typeof lockTap>[0];
  const group = (sealed: object) => ({ ...pair(sealed), group: { kind: "group", ownerId: "anna", members: [] } }) as Parameters<typeof lockTap>[0];
  assert.equal(lockTap(pair({ on: false }), "ravi"), "on");
  assert.equal(lockTap(pair({ on: false, off: true }), "ravi"), "on");
  assert.equal(lockTap(pair({ on: false, ready: false }), "ravi"), "on", "it is tried: they may have come in the meantime");
  assert.equal(lockTap(pair({ on: true }), "ravi"), "box");
  // In a group its owner decides. One that never had it can be turned on by anyone in it.
  assert.equal(lockTap(group({ on: false, off: true }), "ravi"), "box");
  assert.equal(lockTap(group({ on: false, off: true }), "anna"), "on");
  assert.equal(lockTap(group({ on: false }), "ravi"), "on");
  assert.deepEqual([maySwitch(group({ on: true }), "ravi"), maySwitch(group({ on: true }), "anna")], [false, true]);
  // Somebody without keys: it comes by itself later, unless a person turned it off.
  assert.equal(waitsForOthers(pair({ on: false }), "no-devices"), true);
  assert.equal(waitsForOthers(pair({ on: false }), "not_ready"), true);
  assert.equal(waitsForOthers(pair({ on: false, off: true }), "no-devices"), false);
  assert.equal(waitsForOthers(pair({ on: false }), "not-approved"), false);
});

test("a changed icon font has a new address, or phones go on with the old one", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));
  const address = `/fonts/material-symbols-rounded.woff2?v=${createHash("sha256").update(read("public/fonts/material-symbols-rounded.woff2")).digest("hex").slice(0, 8)}`;
  for (const path of ["index.html", "src/index.css", "public/service-worker.js"]) assert.ok(read(path).toString().includes(address), `${path}: run node scripts/icon-font-address.mjs`);
});

test("pop-ups are short", () => {
  assert.equal(shortText("Post shared."), "Post shared.");
  assert.equal(shortText("TypeError: Failed to fetch"), "No connection. Try again.");
  assert.equal(shortText("Cannot read properties of undefined (reading 'x')"), "Something went wrong. Try again.");
  for (const inside of ["Supabase could not check the sign-in.", "Could not connect to Supabase Realtime.", "JWT expired", "websocket error", "invalid refresh token", "Internal Server Error"]) assert.equal(shortText(inside), "Something went wrong. Try again.", inside);
  const long = shortText("The other person is not taking requests from people they do not know at the moment because of their settings. You can ask them to change it. Then try again later.");
  assert.ok(long.length <= 72 && long.endsWith("…"), long);
  assert.equal(shortText("Could not send this. Check your connection and then try the whole thing again from the start of the list."), "Could not send this.");
  assert.equal(shortText("https://example.com/?post=abc"), "https://example.com/?post=abc");
  // A Telugu line is longer in the file than on the screen, so it stays whole where the English one does.
  const told = "ప్రస్తుతం మీ ఖాతా సృష్టించలేకపోయాం. కొన్ని నిమిషాల తర్వాత మళ్లీ ప్రయత్నించండి.";
  assert.ok(told.length > 72);
  assert.equal(shortText(told), told);
  assert.ok(shortText("ఇది చాలా పొడవైన మాట ".repeat(12)).endsWith("…"));
  assert.ok(isProblem("Could not delete. Try again.") && isProblem("You are offline. Not deleted.") && !isProblem("Reel shared.") && !isProblem("Sent to Anil."));
});

test("a video copy fits the network and the phone", () => {
  const phone = { screen: 1080, slow: false };
  assert.equal(chooseHeight({ kind: "2g", speed: 9 }, phone), 240);
  assert.equal(chooseHeight({ kind: "3g" }, phone), 240);
  assert.equal(chooseHeight({}, phone), 480, "nothing measured yet");
  assert.equal(chooseHeight({ speed: 0.8 }, phone), 240);
  assert.equal(chooseHeight({ speed: 2.5 }, phone), 480);
  assert.equal(chooseHeight({ speed: 20, kind: "4g" }, phone), 720);
  assert.equal(chooseHeight({ speed: 20, saving: true }, phone), 480);
  assert.equal(chooseHeight({ speed: 20 }, { screen: 1080, slow: true }), 480);
  assert.deepEqual([lighter(720), lighter(480), lighter(240)], [480, 240, null]);
  assert.equal(speedOf([]), undefined);
  assert.equal(speedOf([{ bits: 8e6, ms: 1000 }, { bits: 8e6, ms: 1000 }, { bits: 1e5, ms: 1 }]), 8);
});

const settle = (reading: Reading, place: Place, turns: number, top?: number) => { for (let turn = 0; turn < turns; turn += 1) place = nextPlace(place, reading, top); return place.rung; };
test("a call steps down at once and up slowly", () => {
  const start = { rung: firstRung, good: 0 };
  assert.equal(nextPlace(start, { loss: 0.3, rtt: 100 }).rung, firstRung - 2);
  assert.equal(nextPlace(start, { loss: 0.1, rtt: 100 }).rung, firstRung - 1);
  assert.equal(nextPlace(start, { loss: 0, rtt: 80, room: 9e6 }).rung, firstRung, "one good look is not enough");
  assert.equal(settle({ loss: 0, rtt: 80, room: 9e6 }, start, 40), ladder.length - 1);
  assert.equal(settle({ loss: 0, rtt: 80, room: 150_000 }, start, 40), soundOnly + 1, "a 3G line keeps the smallest picture");
  // Browsers cap their estimate at about what they may send: that must not keep a fast line on a low step.
  let capped: Place = start;
  for (let turn = 0; turn < 40; turn += 1) capped = nextPlace(capped, { loss: 0, rtt: 30, room: ladder[capped.rung].video * 1.04 });
  assert.equal(capped.rung, ladder.length - 1);
  let swings = 0;
  for (let turn = 0, place: Place = { rung: 4, good: 0 }; turn < 60; turn += 1) { const next = nextPlace(place, { loss: place.rung >= 5 ? 0.12 : 0, rtt: 80, room: 5e6 }); if (next.rung > place.rung) swings += 1; place = next; }
  assert.ok(swings <= 4, `it tried a step that is too much ${swings} times in two minutes`);
  assert.equal(settle({ loss: 0, rtt: 80, room: 9e6 }, start, 40, savingRung), savingRung, "less data is respected");
  assert.ok(settle({ loss: 0.03, rtt: 200, room: 9e6 }, start, 40) === firstRung, "a middling line holds");
  for (let rung = 1; rung < ladder.length; rung += 1) assert.ok(ladder[rung].video > ladder[rung - 1].video && ladder[rung].audio >= ladder[rung - 1].audio);
});

test("on a very weak line the picture stops and the voice goes on, and the picture comes back", () => {
  const weak = { loss: 0.15, rtt: 900, room: 40_000 };
  let place: Place = { rung: soundOnly + 1, good: 0 };
  place = nextPlace(place, weak);
  assert.equal(place.rung, soundOnly + 1, "one bad look does not take the picture away");
  place = nextPlace(nextPlace(place, weak), weak);
  assert.equal(place.rung, soundOnly);
  assert.equal(ladder[soundOnly].video, 0);
  assert.ok(ladder[soundOnly].audio >= 16_000, "the voice stays clear");
  assert.equal(settle(weak, place, 60), soundOnly, "it waits for as long as the line is weak");
  let looks = 0;
  while (place.rung === soundOnly && looks < 60) { place = nextPlace(place, { loss: 0, rtt: 120, room: 60_000 }); looks += 1; }
  assert.ok(looks >= 3 && looks <= 15, `the picture came back after ${looks * 2} seconds`);
  // A phone that is busy, on a line that is fine, does not lose its picture.
  assert.equal(settle({ loss: 0, rtt: 60, busy: true }, { rung: soundOnly + 1, good: 0 }, 20), soundOnly + 1);
});

test("a relay far away does not hold the picture down", () => {
  const start = { rung: firstRung, good: 0 };
  assert.equal(settle({ loss: 0, rtt: 480, base: 450 }, start, 40), ladder.length - 1, "always this long: the way is long, the line is not full");
  assert.equal(settle({ loss: 0, rtt: 480 }, start, 40), firstRung);
  assert.equal(nextPlace(start, { loss: 0, rtt: 1200, base: 450 }).rung, firstRung - 1, "much longer than usual: the line is full");
});

test("a voice call is measured by what a voice needs", () => {
  const line = { loss: 0, rtt: 60, room: 300_000 };
  let place: Place = { rung: firstRung, good: 0 };
  for (let turn = 0; turn < 40; turn += 1) place = nextPlace(place, line, ladder.length - 1, true);
  assert.equal(ladder[place.rung].audio, 96_000);
});

test("the small call window stays on the screen and goes to a side", () => {
  const room = { width: 400, height: 800, margin: 10 };
  const size = { ratio: 1.36, least: 104, most: 1200 };
  assert.deepEqual(fit({ x: -50, y: 9999, width: 150 }, room, size), { width: 150, x: 10, y: 800 - 150 * 1.36 - 10 });
  assert.equal(widest(room, size), 380);
  assert.equal(restingPlace({ x: 120, y: 100, width: 150 }, { x: 0, y: 0 }, room, size).x, 10);
  assert.equal(restingPlace({ x: 120, y: 100, width: 150 }, { x: 1.5, y: 0 }, room, size).x, 240, "a throw carries it across");
  // Two fingers move apart: twice the width, and the point between them stays where it is on the window.
  const from = { x: 100, y: 100, width: 150 };
  const grown = pinched(from, { x: 175, y: 200, apart: 100 }, { x: 175, y: 200, apart: 200 }, room, size);
  assert.equal(grown.width, 300);
  assert.ok(Math.abs((175 - grown.x) / 300 - 0.5) < 1e-9);
});
test("a video call made small shrinks from the whole screen into a small upright window that two fingers can size", () => {
  for (const [width, height] of [[360, 740], [392, 850], [1280, 720]]) {
    const room = { width, height, margin: 10 };
    const limits = pictureLimits(width);
    const size = { ratio: 16 / 9, ...limits };
    const small = restingPlace({ x: 100_000, y: 108, width: limits.start }, { x: 0, y: 0 }, room, size);
    assert.ok(small.width <= width * 0.36 && small.width >= 96, `${width}: starts ${small.width} wide`);
    assert.equal(small.x + small.width, width - room.margin, "at the right side");
    const middle = { x: small.x + small.width / 2, y: small.y + 60 };
    const large = fit(pinched(small, { ...middle, apart: 40 }, { ...middle, apart: 400 }, room, size), room, size);
    assert.ok(large.width >= Math.min(width * 0.6, limits.start * 2), `${width}: grows to ${large.width}`);
    assert.ok(large.width * size.ratio <= height - 20 && large.width <= width * 0.8, "some of the chat can still be seen");
    assert.equal(fit(pinched(large, { ...middle, apart: 400 }, { ...middle, apart: 10 }, room, size), room, size).width, limits.least);
    const from = wholeScreen(room, size);
    assert.deepEqual([from.x, from.width], [0, width]);
    assert.ok(Math.abs(from.y + from.width * size.ratio / 2 - height / 2) < 1e-9);
  }
});
test("the small call window stays below the strip at the top", () => {
  const room = { width: 392, height: 850, margin: 10, top: 44 };
  const size = { ratio: 16 / 9, least: 92, most: 294 };
  assert.equal(fit({ x: 300, y: -200, width: 125 }, room, size).y, 54);
  assert.ok(fit({ x: 0, y: 0, width: 900 }, { ...room, height: 400 }, size).width * size.ratio <= 400 - 44 - 20 + 0.01, "and fits in what is left");
});
test("the history page shows what this phone knows at once, and the server's list with it", () => {
  const film = (id: string, more: Partial<FeedPost> = {}, height = 640): FeedPost => ({ id, authorId: "a", authorName: "A", kind: "reel", media: { id: `m${id}`, name: "v.mp4", url: `/v/${id}`, mimeType: "video/mp4", size: 1, width: height * 9 / 16, height } as FeedPost["media"], caption: id, createdAt: `2026-12-0${id}`, likeCount: 0, commentCount: 0, repostCount: 0, liked: false, saved: false, reposted: false, ...more });
  const feed = [film("5", { saved: true }), film("4", { likeCount: 2, liked: true }), film("3", { likeCount: 9 }, 1920), film("2"), film("1", { saved: true, media: null, kind: "post" })];
  const lists = { interested: ["2", "4"], notInterested: ["3"] };
  const shown = (kind: HistoryKind, ids: string[] = [], seen: string[] = []) => historyOf(kind, ids, feed, lists, seen).map((post) => post.id);
  assert.deepEqual(shown("saved"), ["5", "1"]);
  assert.deepEqual(shown("saved", ["1", "4", "5"]), ["1", "5"], "in the order they were saved; one that is saved no more has gone at once");
  assert.deepEqual(shown("saved", ["1"]), ["5", "1"], "one that was saved a moment ago comes first");
  assert.deepEqual(shown("liked"), ["4"]);
  assert.deepEqual(shown("top"), ["3", "4"]);
  assert.deepEqual(historyKinds, ["watched", "saved", "liked", "top", "interested", "notInterested"]);
  assert.deepEqual(shown("interested"), ["4", "2"], "the latest choice first");
  assert.deepEqual(shown("notInterested"), ["3"]);
  assert.deepEqual(shown("watched", ["2", "3"], ["3", "5"]), ["3", "5", "2"], "what was watched just now, then the rest, each once");
});
test("the menu of a message stands on its side and whole between the bars", () => {
  const room = { left: 8, top: 68, right: 385, bottom: 640 };
  const menu = { width: 224, height: 420 };
  const inside = (place: { left: number; top: number }, height = menu.height) => place.left >= room.left && place.left + menu.width <= room.right && place.top >= room.top && place.top + height <= room.bottom;
  // The message of the screen recording: in the middle of the screen, with too little room under it.
  const middle = menuPlace({ left: 220, top: 377, right: 381, bottom: 410 }, menu, room, true, true);
  assert.deepEqual([middle.left, middle.top], [157, 220]);
  assert.ok(inside(middle));
  // With room, it stands just under or just above the message.
  assert.equal(menuPlace({ left: 220, top: 100, right: 381, bottom: 133 }, menu, room, true, true).top, 139);
  assert.equal(menuPlace({ left: 12, top: 600, right: 170, bottom: 633 }, menu, room, false, false).top, 174);
  assert.equal(menuPlace({ left: 12, top: 600, right: 170, bottom: 633 }, menu, room, false, false).left, 12);
  // A phone held sideways: taller than the room, so it starts at the top and scrolls.
  const low = menuPlace({ left: 220, top: 90, right: 381, bottom: 123 }, menu, { ...room, bottom: 268 }, true, true);
  assert.deepEqual([low.top, low.most], [68, 200]);
});

test("the spring ends in the same place at 60, 120 and 165 frames a second", () => {
  const run = (rate: number) => { let value = 0, speed = 0, highest = 0; for (let time = 0; time < 0.6; time += 1 / rate) { [value, speed] = springStep(value, speed, 100, 1 / rate); highest = Math.max(highest, value); } return { value, highest }; };
  for (const rate of [30, 60, 90, 120, 165]) { const { value, highest } = run(rate); assert.ok(Math.abs(value - 100) < 0.5 && highest < 103, `${rate}: ${value} ${highest}`); }
});

test("a refresh keeps the older posts that were loaded, unless too much came between", () => {
  const post = (number: number) => ({ id: `p${number}`, createdAt: `2026-01-01T00:00:${String(number).padStart(2, "0")}Z` }) as never;
  const list = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => post(from - index));
  const place = (number: number) => ({ before: `2026-01-01T00:00:${String(number).padStart(2, "0")}Z`, beforeId: `p${number}` });
  const shown = { feed: list(20, 5), feedNext: place(5) };
  const next = withOlderPosts(shown, list(21, 12), place(12));
  assert.deepEqual(next.feed.map((item: { id: string }) => item.id), list(21, 5).map((item: { id: string }) => item.id));
  assert.deepEqual(next.feedNext, place(5));
  assert.deepEqual(withOlderPosts({ feed: list(20, 1), feedNext: null }, list(21, 12), place(12)).feedNext, null, "all were loaded");
  assert.deepEqual(withOlderPosts(shown, list(40, 31), place(31)).feedNext, place(31), "a gap is filled again on the way down");
  assert.deepEqual(withOlderPosts(shown, list(6, 5), null), { feed: list(6, 5), feedNext: null });
});

test("a new message makes one sound, in INChat or from the phone, never both and never none", () => {
  const base = { hidden: false, focused: true, chatOpen: false, locked: false, pushOn: true, noticesAllowed: true, sound: true };
  assert.deepEqual(alertPlan(base), { tone: true, banner: true, notice: false });
  assert.deepEqual(alertPlan({ ...base, chatOpen: true }), { tone: true, banner: false, notice: false });
  assert.deepEqual(alertPlan({ ...base, hidden: true, focused: false }), { tone: false, banner: false, notice: false }, "the server's notification rings");
  assert.equal(alertPlan({ ...base, focused: false }).tone, false, "a window beside another one gets the notification");
  assert.deepEqual(alertPlan({ ...base, hidden: true, focused: false, pushOn: false }), { tone: false, banner: false, notice: true });
  assert.equal(alertPlan({ ...base, hidden: true, focused: false, pushOn: false, noticesAllowed: false }).tone, true);
  assert.equal(alertPlan({ ...base, sound: false }).tone, false);
  assert.equal(alertPlan({ ...base, locked: true }).banner, false);
  assert.equal(alertPlan({ ...base, focused: false }).banner, false, "and only the notification");
});
test("on a phone the phone's own notification is the only sign of a message", () => {
  const base = { hidden: false, focused: true, chatOpen: false, locked: false, pushOn: true, noticesAllowed: true, sound: true, onPhone: true };
  assert.deepEqual(alertPlan(base), { tone: false, banner: false, notice: false });
  assert.deepEqual(alertPlan({ ...base, focused: false }), { tone: false, banner: false, notice: false });
  assert.deepEqual(alertPlan({ ...base, chatOpen: true }), { tone: true, banner: false, notice: false }, "the chat itself is on the screen");
  assert.deepEqual(alertPlan({ ...base, pushOn: false }), { tone: true, banner: true, notice: false }, "without notifications INChat shows it itself");
});

test("contacts brought by the Android app are read from the address", () => {
  assert.deepEqual(readContacts(`#contacts=${Buffer.from("919876543210\nఅ@x.in\nnot a number").toString("base64url")}`), { emails: ["అ@x.in"], phones: ["919876543210"] });
  assert.equal(readContacts("#contacts=no"), "refused");
  assert.equal(readContacts("#contacts=%%"), null);
  assert.equal(readContacts("#type=recovery"), null);
});

test("month and day words follow the app's language", () => {
  const at = new Date(2026, 11, 30, 12, 0);
  assert.equal(dateText(at, { month: "short" }, "te"), "డిసెం");
  assert.equal(dateText(at, { month: "long" }, "te"), "డిసెంబర్");
  assert.match(dateText(at, { weekday: "short", day: "numeric", month: "short" }, "en"), /Wed.*(30 Dec|Dec 30)/);
  assert.match(dayAndTime(at, { month: "long" }, "te"), /^డిసెంబర్, /);
});

test("the words of encrypted chats have their Telugu", async () => {
  const { teSealed } = await import("../src/i18n/teSealed.ts");
  const { te } = await import("../src/i18n/te.ts");
  const { teMore } = await import("../src/i18n/teMore.ts");
  const source = ["Sealed", "SealedSheets"].map((name) => readFileSync(new URL(`../src/components/Chats/${name}.tsx`, import.meta.url), "utf8")).join("\n");
  const said = [...source.matchAll(/\bt\("([^"]+)"/g)].map((match) => match[1]);
  assert.ok(said.length > 40);
  assert.deepEqual(said.filter((text) => !(text in { ...teMore, ...te, ...teSealed })), []);
});

test("the two plain pop-up sentences can be said in the chosen language", () => {
  speakShortly((text) => `te:${text}`);
  assert.equal(shortText("TypeError: Failed to fetch"), "te:No connection. Try again.");
  assert.equal(shortText("Cannot read properties of undefined (reading 'x')"), "te:Something went wrong. Try again.");
  assert.equal(shortText("Post shared."), "Post shared.");
  speakShortly((text) => text);
});

test("every sentence put through t has its Telugu", async () => {
  const { teGet } = await import("../src/i18n/teGet.ts");
  const { teChats } = await import("../src/i18n/teChats.ts");
  const { teSealed } = await import("../src/i18n/teSealed.ts");
  const { teMore } = await import("../src/i18n/teMore.ts");
  const { te } = await import("../src/i18n/te.ts");
  const { teAdmin } = await import("../src/i18n/teAdmin.ts");
  const words = { ...teAdmin, ...teGet, ...teChats, ...teSealed, ...teMore, ...te };
  const source = readdirSync(new URL("../src", import.meta.url), { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name))
    .map((name) => readFileSync(new URL(`../src/${name.replaceAll("\\", "/")}`, import.meta.url), "utf8")).join("\n");
  const said = [...source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string);
  assert.ok(said.length > 2000);
  assert.deepEqual(said.filter((text) => !(text in words)), []);
});

test("the install page has its own Telugu for every line, the same as the app's where both have it", async () => {
  const { teGet } = await import("../src/i18n/teGet.ts");
  const { teChats } = await import("../src/i18n/teChats.ts");
  const { teSealed } = await import("../src/i18n/teSealed.ts");
  const { teMore } = await import("../src/i18n/teMore.ts");
  const { te } = await import("../src/i18n/te.ts");
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const marked = [...read("get/index.html").matchAll(/<\w+[^<>]*\sdata-t(?=[\s>])[^<>]*>([^<]*)</g)].map((match) => match[1].trim());
  const said = [...read("src/get/main.ts").matchAll(/\bt\("([^"]+)"/g)].map((match) => match[1]);
  assert.equal(marked.length, [...read("get/index.html").matchAll(/\sdata-t(?=[\s>])/g)].length);
  assert.deepEqual([...marked, ...said].filter((text) => !(text in teGet)), []);
  const app: Record<string, string> = { ...teChats, ...teSealed, ...teMore, ...te };
  assert.deepEqual(Object.keys(teGet).filter((text) => text in app && app[text] !== teGet[text]), []);
});

test("the words for a message without text are said in Telugu, and read as before in English", async () => {
  const { teChats } = await import("../src/i18n/teChats.ts");
  const { teSealed } = await import("../src/i18n/teSealed.ts");
  const { teMore } = await import("../src/i18n/teMore.ts");
  const { te } = await import("../src/i18n/te.ts");
  const { teAdmin } = await import("../src/i18n/teAdmin.ts");
  const words: Record<string, string> = { ...teAdmin, ...teChats, ...teSealed, ...teMore, ...te };
  const english = (text: string, values?: Record<string, string>) => text.replace(/\{(\w+)\}/g, (whole, key: string) => values?.[key] ?? whole);
  const asked: string[] = [];
  const telugu = (text: string, values?: Record<string, string>) => { asked.push(text); return english(words[text] ?? text, values); };
  const lines = [...kindNames, "📷 View once photo", "📷 Photo", "📷 Photo · at the beach", "📷 3 photos", "🎥 2 videos · trip", "🎤 Voice message",
    "📹 Video message", "📍 Live location", "👤 Contact", "📊 Poll", "📅 Event", "Poll: lunch?", "Event: Diwali", "Contact: Ravi"];
  for (const line of lines) assert.equal(kindWords(line, english), line);
  for (const line of lines) assert.notEqual(kindWords(line, telugu), line, line);
  assert.deepEqual(asked.filter((text) => !(text in words)), []);
  assert.equal(kindWords("📷 Photo · at the beach", telugu), `📷 ${words.Photo} · at the beach`);
  for (const own of ["📷 at the beach", "📄 notes.pdf", "📊 Photo or video?", "See you at 5 · room 2", ""]) assert.equal(kindWords(own, telugu), own);
  assert.deepEqual(["📷 Photo", "Attachment", "Sticker", "see you"].map(looksLikeKindWords), [true, true, false, false]);
  assert.deepEqual(["You", "Someone", "Ravi"].map((name) => personName(name, telugu)), [words.You, words.Someone, "Ravi"]);
});

test("the time in a list is told in this phone's own time zone and language", () => {
  const now = new Date(2026, 11, 28, 10, 0);
  assert.match(listTime(new Date(2026, 11, 28, 9, 5).toISOString(), "en", now), /^9:05\sAM$/);
  assert.equal(listTime(new Date(2026, 11, 27, 23, 59).toISOString(), "en", now), "Yesterday");
  assert.equal(listTime(new Date(2026, 11, 3, 12, 0).toISOString(), "en", now), "Dec 3");
  assert.equal(listTime(new Date(2025, 11, 3, 12, 0).toISOString(), "en", now), "Dec 3, 2025");
  assert.equal(listTime("", "en", now), "");
});

test("when someone was last active reads as before in English and has its Telugu", async () => {
  const { teMore } = await import("../src/i18n/teMore.ts");
  const now = Date.parse("2026-12-29T10:00:00Z");
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  assert.deepEqual([null, ago(0), ago(1), ago(45), ago(60), ago(4320)].map((at) => formatLastActive(at, now)),
    ["Offline", "Active just now", "Active 1 minute ago", "Active 45 minutes ago", "Active 1 hour ago", "Active 3 days ago"]);
  const asked: string[] = [];
  for (const at of [null, ago(0), ago(1), ago(45), ago(60), ago(120), ago(1440), ago(4320)]) formatLastActive(at, now, (text) => { asked.push(text); return text; });
  assert.equal(new Set(asked).size, 8);
  assert.deepEqual(asked.filter((text) => !(text in teMore)), []);
});

test("news of who is online changes only the people it is about", () => {
  const chat = { id: "a", online: false, lastSeenAt: null };
  const same = { id: "b", online: true, lastSeenAt: "x" };
  const data = { chats: [chat, same], directory: [{ ...chat }], feed: [] } as unknown as Parameters<typeof withPresence>[0];
  const next = withPresence(data, [{ id: "a", online: true, lastSeenAt: "y" }, { id: "b", online: true, lastSeenAt: "x" }]);
  assert.equal(next.chats[0].online, true);
  assert.equal(next.directory[0].lastSeenAt, "y");
  assert.equal(next.chats[1], data.chats[1], "the others are not drawn again");
  assert.equal(withPresence(next, [{ id: "a", online: true, lastSeenAt: "y" }]), next, "no news, nothing to draw");
});

test("two deletes inside the undo time each keep their own bar and clock", async (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  let shown: Waiting<{ label: string }>[] = [];
  const queue = undoQueue<{ label: string }>((waiting) => { shown = waiting; });
  const bars = () => shown.map((one) => `${one.label} ${one.left}`);
  const first = queue({ label: "Call deleted" }, 5);
  context.mock.timers.tick(3000);
  const second = queue({ label: "Note deleted" }, 5);
  assert.deepEqual(bars(), ["Call deleted 2", "Note deleted 5"]);
  context.mock.timers.tick(2000);
  assert.equal(await first, false, "its time is up");
  assert.deepEqual(bars(), ["Note deleted 3"], "the second bar stays, with its own time");
  shown[0].undo();
  assert.equal(await second, true);
  assert.deepEqual(bars(), []);

  const third = queue({ label: "one" }, 5);
  const fourth = queue({ label: "two" }, 5);
  shown[0].undo();
  assert.equal(await third, true, "the earlier delete can still be undone after a later one");
  context.mock.timers.tick(5000);
  assert.equal(await fourth, false);
  assert.equal(await queue({ label: "none" }, 0), false, "with no undo time it goes at once");
});

test("a disappearing message is due by its own time, and only one sent after the timer was set", () => {
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 28, hour)).toISOString();
  const message = (id: number, createdAt: string) => ({ id, createdAt }) as never;
  const chat = { disappearSeconds: 86_400, disappearSince: at(2), messages: [message(1, at(1)), message(2, at(3)), message(3, at(5)), message(-4, at(3))] };
  const now = Date.parse(at(3)) + 86_400_000;
  assert.deepEqual(dueNow([chat], now), { due: [2], next: Date.parse(at(5)) + 86_400_000 });
  assert.deepEqual(dueNow([{ ...chat, disappearSeconds: 0 }], now + 1e9), { due: [], next: null });
  assert.deepEqual(dueNow([{ ...chat, disappearSince: undefined }], now + 1e9), { due: [], next: null });
});

test("the install page shows another chat wallpaper each time, one that suits day or night", () => {
  const walls = [{ id: "pattern-dots" }, { id: "sea", background: "url(\"data:image/svg+xml,%3Cstop stop-color='%23071029'/%3E%3Cstop stop-color='%23173063'/%3E\")" }, { id: "dunes", background: "linear-gradient(#ffd9a0, #f08c6b)" }];
  assert.ok(brightnessOf(walls[1].background!) < 0.3 && brightnessOf(walls[2].background!) > 0.6);
  const all = (night: boolean, last = "") => new Set([0, 0.3, 0.6, 0.99].map((chance) => pickWall(walls, night, last, () => chance).id));
  assert.deepEqual(all(false), new Set(["pattern-dots", "dunes"]));
  assert.deepEqual(all(true), new Set(["pattern-dots", "sea"]));
  assert.deepEqual(all(false, "dunes"), new Set(["pattern-dots"]), "never the same twice in a row");
  assert.equal(pickWall(walls.slice(0, 1), true, "pattern-dots").id, "pattern-dots", "unless there is no other");
});

test("a page or a part that was fetched ahead is there with the first drawing, not after an empty one", async () => {
  const { createElement } = await import("react");
  const { renderToString } = await import("react-dom/server");
  const { loadParts, page, part } = await import("../src/utils/part.ts");
  const Words = ({ say }: { say: string }) => createElement("b", null, say);
  const Page = page(async () => Words);
  const Part = part(async () => Words);
  assert.ok(!renderToString(createElement(Part, { say: "hello" })).includes("hello"), "not fetched yet: nothing for a moment");
  await loadParts();
  assert.equal(renderToString(createElement(Page, { say: "settings" })), "<b>settings</b>");
  assert.equal(renderToString(createElement(Part, { say: "sheet" })), "<b>sheet</b>");
});

test("one to three emoji are big and each has its own way to move", () => {
  assert.deepEqual(bigEmoji("❤️"), ["❤️"]);
  assert.deepEqual(bigEmoji(" 😂 👍🏽😭 "), ["😂", "👍🏽", "😭"], "a skin tone belongs to its hand");
  assert.deepEqual(bigEmoji("👨‍👩‍👧‍👦🇮🇳"), ["👨‍👩‍👧‍👦", "🇮🇳"], "a family is one, a flag is one");
  for (const text of ["", "  ", "😂😂😂😂", "ok 👍", "12", "#", "©"]) assert.equal(bigEmoji(text), null, JSON.stringify(text));
  assert.deepEqual(["❤️", "👋🏽", "😂", "🎉", "⚽", "😴", "👍", "🫠"].map(moveOf), ["beat", "wave", "shake", "party", "spin", "float", "bounce", "bounce"]);
});

test("a chat stops being encrypted only where somebody in it said so", () => {
  const no = () => false, yes = () => true;
  assert.deepEqual([marksIn(7), marksIn([7, 9]), marksIn(undefined)], [[7], [7, 9], []], "what an older version kept is still understood");
  assert.deepEqual(joinMarks([], [7], no), [7], "anybody may say that it is encrypted");
  assert.deepEqual(joinMarks([7], [], no), [7], "and the server cannot take it back");
  assert.deepEqual(joinMarks([7], [7, 12], no), [7]);
  assert.deepEqual(joinMarks([7], [7, 12], yes), [7, 12]);
  assert.deepEqual(joinMarks([7], [7, 12, 20], no), [7], "an end that is not proven takes the next start with it");
  assert.deepEqual(joinMarks([7, 12], [7, 12, 20], no), [7, 12, 20]);
  assert.deepEqual(joinMarks([7, 12], [], no), [7, 12], "what this device knew stays");
  assert.deepEqual(joinMarks([9], [7, 12], (id) => id === 12), [7, 12], "the earliest start counts");
  assert.deepEqual(joinMarks([7, 12], [7, 12], no, [15]), [7, 12, 15], "a sealed word that it is on again is enough");
  assert.deepEqual([joinMarks([Infinity], [], no), joinMarks([Infinity], [7, 12], no), joinMarks([Infinity], [7, 12], yes)], [[], [7], [7, 12]], "known to be encrypted, not since when");
  assert.deepEqual([[7], [7, 12], [7, 12, 20]].map(isOn), [true, false, true]);
  assert.deepEqual([5, 7, 8, 12, 13, 20, 21].map((id) => sealedAt([7, 12, 20], id)), [false, false, true, true, false, false, true]);
});

test("what a person may do in a group, as the screen shows it", () => {
  const group = { kind: "group" as const, ownerId: "o", rules: { write: "admins", media: "everyone", add: "everyone" } as const, members: [{ id: "o", name: "O" }, { id: "a", name: "A", admin: ["info"] }, { id: "m", name: "M" }] };
  assert.deepEqual(["o", "a", "m"].map((id) => mayWrite(group, id)), [true, true, false]);
  assert.deepEqual(["o", "a", "m"].map((id) => maySendFiles(group, id)), [true, true, false], "who may not write sends no photos either");
  assert.deepEqual(["o", "a", "m"].map((id) => maySendFiles({ ...group, rules: { write: "everyone", media: "admins", add: "admins" } }, id)), [true, true, false]);
  assert.deepEqual(["o", "a", "m", "x"].map((id) => mayIn(group, id, "add")), [true, true, true, false]);
  assert.deepEqual(["o", "a", "m"].map((id) => mayIn(group, id, "info")), [true, true, false]);
  assert.deepEqual(["o", "a"].map((id) => mayIn(group, id, "delete")), [true, false]);
  assert.ok(mayWrite(undefined, "m") && maySendFiles({ kind: "saved", ownerId: "m", members: [] }, "m"), "outside groups nothing is held back");
});

test("the authenticator app can be opened from a phone, not from a computer", () => {
  const android = authenticatorApps("Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/143 Mobile Safari/537.36");
  assert.deepEqual(android.map(({ name }) => name), ["Google Authenticator", "Microsoft Authenticator", "Authy"]);
  for (const { link } of android) assert.match(link, /^intent:#Intent;package=[a-z0-9.]+;end$/);
  assert.deepEqual(authenticatorApps("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1").map(({ link }) => link), ["googleauthenticator://"]);
  assert.deepEqual(authenticatorApps("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143 Safari/537.36"), []);
});

test("a long list is drawn in parts, and never more than it has", () => {
  const parts = [14];
  while (parts[parts.length - 1] < 71) parts.push(nextCount(parts[parts.length - 1], 71, 14));
  assert.deepEqual(parts, [14, 28, 42, 56, 70, 71]);
  assert.equal(nextCount(14, 9, 14), 9);
});
