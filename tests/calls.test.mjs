import assert from "node:assert/strict";
import test from "node:test";
import { awayGraceMs, lookAtCall } from "../server/calls.mjs";
import { ladder, mobileRung, nextPlace } from "../src/services/callLadder.ts";
import { routesOf } from "../src/utils/speaker.ts";

const call = { callerId: "a", recipientId: "b", status: "active" };
const seen = (...ids) => (id) => ids.includes(id);

test("a call outlives a short absence, and ends after a long one", () => {
  assert.deepEqual(lookAtCall(call, seen("a", "b"), 1000), { away: {}, same: true, over: false });
  const gone = lookAtCall(call, seen("a"), 1000);
  assert.deepEqual(gone, { away: { b: 1000 }, same: false, over: false });
  assert.equal(lookAtCall({ ...call, away: gone.away }, seen("a"), 1000 + awayGraceMs - 1).over, false);
  assert.equal(lookAtCall({ ...call, away: gone.away }, seen("a"), 1000 + awayGraceMs).over, true);
  assert.deepEqual(lookAtCall({ ...call, away: gone.away }, seen("a", "b"), 90_000).away, {}, "back again: the count starts anew");
});

test("while it rings only the caller has to be there", () => {
  assert.deepEqual(lookAtCall({ ...call, status: "ringing" }, seen("a"), 5).away, {});
  assert.deepEqual(lookAtCall({ ...call, status: "ringing" }, seen("b"), 5).away, { a: 5 });
});

test("full HD is reached on Wi-Fi only", () => {
  const climb = (top) => { let place = { rung: 2, good: 0 }; for (let turn = 0; turn < 60; turn += 1) place = nextPlace(place, { loss: 0, rtt: 40, room: 9e6 }, top); return ladder[place.rung].height; };
  assert.equal(climb(ladder.length - 1), 1080);
  assert.equal(climb(mobileRung), 720);
  assert.equal(ladder[nextPlace({ rung: ladder.length - 1, good: 0 }, { loss: 0, rtt: 40 }, mobileRung).rung].height, 720, "from Wi-Fi to mobile data in the middle of a call");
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
