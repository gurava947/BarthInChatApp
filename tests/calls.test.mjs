import assert from "node:assert/strict";
import test from "node:test";
import { awayGraceMs, lookAtCall, ringingGraceMs } from "../server/calls.mjs";
import { ladder, lightRung, nextPlace, savingRung } from "../src/services/callLadder.ts";
import { giveUpAfter, keepPath } from "../src/services/callPath.ts";
import { callDataOf, highestRung, savesData } from "../src/utils/callData.ts";
import { routesOf, startsLoud } from "../src/utils/speaker.ts";

const call = { callerId: "a", recipientId: "b", status: "active" };
const seen = (...ids) => (id) => ids.includes(id);
/** Lets time pass in small steps: in one large step every timer set on the way would count from its end. */
const pass = (context, time) => { for (let gone = 0; gone < time; gone += 100) context.mock.timers.tick(100); };

test("a call outlives a short absence, and ends after a long one", () => {
  assert.deepEqual(lookAtCall(call, seen("a", "b"), 1000), { away: {}, same: true, over: false });
  const gone = lookAtCall(call, seen("a"), 1000);
  assert.deepEqual(gone, { away: { b: 1000 }, same: false, over: false });
  assert.equal(lookAtCall({ ...call, away: gone.away }, seen("a"), 1000 + awayGraceMs - 1).over, false);
  assert.equal(lookAtCall({ ...call, away: gone.away }, seen("a"), 1000 + awayGraceMs).over, true);
  assert.deepEqual(lookAtCall({ ...call, away: gone.away }, seen("a", "b"), 90_000).away, {}, "back again: the count starts anew");
  assert.ok(awayGraceMs >= giveUpAfter(true), "the server does not hang up while the two phones still look for each other");
});

test("while it rings only the caller has to be there", () => {
  assert.deepEqual(lookAtCall({ ...call, status: "ringing" }, seen("a"), 5).away, {});
  assert.deepEqual(lookAtCall({ ...call, status: "ringing" }, seen("b"), 5).away, { a: 5 });
});

test("while it rings a caller who is gone is not waited for as long", () => {
  const ringing = { ...call, status: "ringing", away: { a: 0 } };
  assert.equal(lookAtCall(ringing, seen("b"), ringingGraceMs - 1).over, false);
  assert.equal(lookAtCall(ringing, seen("b"), ringingGraceMs).over, true);
  assert.ok(ringingGraceMs < awayGraceMs);
});

test("full HD is reached on mobile data too, and a weaker phone stops at 720p", () => {
  const climb = (top) => { let place = { rung: 3, good: 0 }; for (let turn = 0; turn < 60; turn += 1) place = nextPlace(place, { loss: 0, rtt: 40, room: 9e6 }, top); return ladder[place.rung].height; };
  assert.equal(climb(highestRung({ saving: false, weak: false })), 1080);
  assert.equal(climb(highestRung({ saving: false, weak: true })), 720);
  assert.equal(highestRung({ saving: true, weak: false }), savingRung);
  assert.equal(ladder[nextPlace({ rung: ladder.length - 1, good: 0 }, { loss: 0, rtt: 40 }, lightRung).rung].height, 720, "the limit went down in the middle of a call");
});

test("Use less data is off unless it was chosen", () => {
  const phone = { type: "cellular", effectiveType: "4g" };
  assert.equal(savesData("never", phone), false);
  assert.equal(savesData("cellular", phone), true);
  assert.equal(savesData("cellular", { type: "wifi", effectiveType: "4g" }), false);
  assert.equal(savesData("cellular", { effectiveType: "3g" }), true);
  assert.equal(savesData("cellular", undefined), false);
  assert.equal(savesData("always", undefined), true);
  // "mobile" was on for everyone before anyone chose it, and kept 5G calls at 240p.
  assert.deepEqual(["mobile", "never", "always", "cellular", "nonsense", undefined].map(callDataOf), ["never", "never", "always", "cellular", "never", "never"]);
});

test("a voice call starts at the ear, a video call on the loudspeaker, and the last choice counts", () => {
  assert.equal(startsLoud("voice", null), false);
  assert.equal(startsLoud("video", null), true);
  assert.equal(startsLoud("voice", true), true);
  assert.equal(startsLoud("video", false), false);
});

test("a call that lost its path looks for a new one again and again for two minutes", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const path = (talked) => { const seen = { sought: 0, over: 0 }; return { seen, ...keepPath({ seek: () => { seen.sought += 1; }, giveUp: () => { seen.over += 1; }, talked: () => talked }) }; };
  const one = path(true);
  one.lost(false);
  pass(context, 1000);
  assert.equal(one.seen.sought, 0, "a gap of a second mends itself");
  pass(context, 1000);
  assert.equal(one.seen.sought, 1);
  one.lost(true);
  one.lost(false);
  pass(context, 117_000);
  assert.ok(one.seen.sought >= 20 && one.seen.sought <= 40, `it tried ${one.seen.sought} times: one row of tries, however often the line reports itself lost`);
  assert.equal(one.seen.over, 0);
  pass(context, 2000);
  assert.equal(one.seen.over, 1);
  const tries = one.seen.sought;
  pass(context, 60_000);
  assert.deepEqual([one.seen.sought, one.seen.over], [tries, 1], "nothing goes on after the call is given up");

  const two = path(true);
  two.lost(false);
  pass(context, 30_000);
  two.found();
  const before = two.seen.sought;
  pass(context, 300_000);
  assert.deepEqual([two.seen.sought, two.seen.over], [before, 0], "found again: it stops looking, and the two minutes start anew the next time");

  const first = path(false);
  first.expect();
  pass(context, 7000);
  assert.equal(first.seen.sought, 0, "a slow line gets time for its first answer");
  pass(context, 30_000);
  assert.ok(first.seen.sought >= 3 && first.seen.sought <= 5, `a first offer that was lost on the way is sent again, ${first.seen.sought} times`);
  first.found();

  const three = path(false);
  three.lost(true);
  pass(context, 45_000);
  assert.equal(three.seen.over, 1, "a call that never connected does not keep anyone waiting for two minutes");
});

test("a change of network is acted on at once, but not twice in a moment", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 50_000 });
  let sought = 0;
  const path = keepPath({ seek: () => { sought += 1; }, giveUp: () => assert.fail("the call was connected"), talked: () => true });
  path.hurry();
  context.mock.timers.tick(0);
  assert.equal(sought, 1, "from Wi-Fi to mobile data while the call is still heard");
  path.hurry();
  path.hurry();
  pass(context, 100);
  assert.equal(sought, 1);
  pass(context, 2000);
  assert.equal(sought, 2, "the second asking is not lost, only later");
  pass(context, 300_000);
  assert.equal(sought, 2, "nothing was lost, so nothing is repeated");
  path.hurry();
  path.stop();
  pass(context, 5000);
  assert.equal(sought, 2);
});

test("while the other phone keeps asking, each offer gets time for its answer", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 50_000 });
  const tries = [];
  const path = keepPath({ seek: () => { tries.push(Date.now()); }, giveUp: () => undefined, talked: () => true });
  path.lost(true);
  for (let turn = 0; turn < 30; turn += 1) { pass(context, 700); path.asked(); }
  const gaps = tries.slice(1).map((at, index) => at - tries[index]);
  assert.ok(tries.length >= 4 && gaps.every((gap) => gap >= 4000), `an answer on a slow line would always come too late: ${gaps}`);
  path.stop();
  // This phone still thinks all is well, and the other one hears nothing: one asking is enough.
  const calm = [];
  const other = keepPath({ seek: () => { calm.push(Date.now()); }, giveUp: () => undefined, talked: () => true });
  other.asked();
  context.mock.timers.tick(0);
  assert.equal(calm.length, 1);
});

test("the two speakers are found by the names Chrome on Android gives them", () => {
  const device = (kind, deviceId, label) => ({ kind, deviceId, label });
  const phone = [device("audioinput", "default", "Default"), device("audioinput", "1", "Speakerphone"), device("audioinput", "2", "Headset earpiece")];
  assert.deepEqual(routesOf(phone, false), { by: "input", loud: "1", normal: "2" });
  assert.deepEqual(routesOf(phone, true), { by: "input", loud: "1", normal: "2" }, "no outputs are listed");
  assert.equal(routesOf([...phone, device("audioinput", "3", "Bluetooth headset")], false).normal, "3");
  assert.equal(routesOf([device("audioinput", "x", "iPhone Microphone")], true), null);
  assert.equal(routesOf([device("audioinput", "1", "")], false), null, "before the microphone is allowed");
});
