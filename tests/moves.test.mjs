import assert from "node:assert/strict";
import test from "node:test";
import { coverPage, isCovered, leavesNow, pickPlaying, showsNow } from "../src/utils/playing.ts";
import { addPart, stillTrue } from "../src/services/keptChats.ts";

const player = () => ({ paused: true, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } });

test("only the video that shows the most plays", () => {
  const a = player(), b = player();
  showsNow(a, 0.6);
  showsNow(b, 0.9);
  assert.deepEqual([a.paused, b.paused], [true, false]);
  showsNow(b, 0.58);
  showsNow(a, 0.62);
  assert.deepEqual([a.paused, b.paused], [true, false], "no flicker between two that show alike");
  showsNow(a, 1);
  assert.deepEqual([a.paused, b.paused], [false, true]);
  leavesNow(a);
  assert.deepEqual([a.paused, b.paused], [true, false]);
  showsNow(b, 0.2);
  assert.equal(b.paused, true);
  leavesNow(b);
  assert.equal(pickPlaying(new Map(), null), null);
});

test("a status over the page stops the video, and it goes on when the last cover closes", () => {
  const a = player();
  showsNow(a, 1);
  const story = coverPage(), call = coverPage();
  assert.equal(a.paused, true);
  showsNow(a, 0.9);
  story();
  story();
  assert.deepEqual([a.paused, isCovered()], [true, true]);
  call();
  assert.deepEqual([a.paused, isCovered()], [false, false]);
  leavesNow(a);
});

test("what the phone keeps of the chats: the last messages, nothing that disappears, nothing that has ended", () => {
  const messages = (from, to) => Array.from({ length: to - from + 1 }, (_, at) => ({ id: from + at }));
  const whole = { user: {}, chats: [{ id: "a", messages: messages(1, 50) }, { id: "b", disappearSeconds: 60, preview: "secret", messages: messages(1, 3) }] };
  const kept = addPart(null, whole, false);
  assert.deepEqual([kept.chats[1].messages.length, kept.chats[1].preview], [0, ""]);
  const later = addPart(kept, { user: {}, chats: [{ id: "a", messages: messages(45, 70) }] }, true);
  assert.deepEqual([later.chats.length, later.chats[0].messages[0].id, later.chats[0].messages.at(-1).id], [1, 11, 70]);
  const deleted = addPart(later, { user: {}, chats: [{ id: "a", messages: messages(1, 2) }] }, false);
  assert.equal(deleted.chats[0].messages.length, 2, "a full answer takes the place of the old one, so deleted messages go");
  const now = Date.parse("2026-01-02T00:00:00Z");
  const old = stillTrue({ user: {}, updates: [{ expiresAt: "2026-01-01T00:00:00Z" }, { expiresAt: "2026-01-03T00:00:00Z" }], locationShares: [{ expiresAt: "2026-01-03T00:00:00Z" }] }, now);
  assert.deepEqual([old.updates.length, old.locationShares.length], [1, 0]);
});
