// How media behaves in INChat, and what a press on it may not do: a video stops when the app is left, sound goes on, one
// thing is heard at a time, and nothing on the screen can be selected, copied or saved by the browser.
import assert from "node:assert/strict";
import test from "node:test";
import { watchPlayers } from "../src/utils/players.ts";
import { keepWhole } from "../src/utils/noCopy.ts";
import { ringsNow } from "../src/utils/ring.ts";
import { filmTaps } from "../src/utils/filmTaps.ts";
import { arrived, comeBackTo, keepPlace, placeOf } from "../src/utils/chatPlace.ts";

class Player {
  paused = true; muted = false; srcObject = null; isConnected = true; dataset = {}; duration = 60; currentTime = 0; playbackRate = 1;
  constructor(page, tagName, more = {}) { this.page = page; this.tagName = tagName; Object.assign(this, more); page.players.push(this); }
  play() { this.paused = false; this.page.tell("play", this); return Promise.resolve(); }
  pause() { if (this.paused) return; this.paused = true; this.page.tell("pause", this); }
}
class Page extends EventTarget {
  hidden = false; players = []; calling = false;
  documentElement = { classList: { contains: () => this.calling } };
  querySelectorAll() { return this.players; }
  tell(name, target) { const event = new Event(name); Object.defineProperty(event, "target", { value: target }); this.dispatchEvent(event); }
  leave() { this.hidden = true; this.tell("visibilitychange", this); }
  back() { this.hidden = false; this.tell("visibilitychange", this); }
}
const page = (session = null, oneAtATime = () => true, covered = () => false) => { const doc = new Page(); watchPlayers(doc, { session, oneAtATime, covered }); return doc; };

test("INChat is left: every video stops, a voice message goes on, a call is not touched", () => {
  const doc = page();
  const film = new Player(doc, "VIDEO"), reel = new Player(doc, "VIDEO", { muted: true, dataset: { goesOn: "" } }), voice = new Player(doc, "AUDIO"), camera = new Player(doc, "VIDEO", { srcObject: {}, muted: true });
  for (const one of [voice, reel, camera]) one.play();
  film.paused = false;
  doc.leave();
  assert.deepEqual([film.paused, reel.paused, voice.paused, camera.paused], [true, true, false, false]);
  // Something behind the screen tries to start one while nobody looks.
  film.play();
  assert.equal(film.paused, true);
  doc.back();
  assert.deepEqual([film.paused, reel.paused], [true, false], "a reel goes on, a film waits for a tap");
});

test("the music of a story that is being made stops with its picture; a reel under a call waits", () => {
  let covered = false;
  const doc = page(null, undefined, () => covered);
  const music = new Player(doc, "AUDIO", { dataset: { goesOn: "" } }), story = new Player(doc, "VIDEO", { muted: true, dataset: { goesOn: "" } }), reel = new Player(doc, "VIDEO", { muted: true, dataset: { goesOn: "page" } });
  for (const one of [music, story, reel]) one.play();
  doc.leave();
  assert.deepEqual([music.paused, story.paused, reel.paused], [true, true, true]);
  covered = true; doc.back();
  assert.deepEqual([music.paused, story.paused, reel.paused], [false, false, true]);
});

test("one thing is heard at a time; what is silent goes on", () => {
  const doc = page();
  const voice = new Player(doc, "AUDIO"), film = new Player(doc, "VIDEO"), silent = new Player(doc, "VIDEO", { muted: true }), call = new Player(doc, "AUDIO", { srcObject: {} });
  silent.play(); call.play(); voice.play();
  film.play();
  assert.deepEqual([voice.paused, film.paused, silent.paused, call.paused], [true, false, false, false]);
  silent.muted = false; doc.tell("volumechange", silent);
  assert.equal(film.paused, true, "its sound was turned on");
});

test("with 'one thing at a time' off, a voice message leaves the others alone", () => {
  const doc = page(null, () => false);
  const film = new Player(doc, "VIDEO"), voice = new Player(doc, "AUDIO");
  film.play(); voice.play();
  assert.deepEqual([film.paused, voice.paused], [false, false]);
});

test("a voice message shows on the lock screen, with buttons that work; a call keeps its own", async () => {
  const session = { metadata: null, playbackState: "none", handlers: {}, setActionHandler(name, work) { this.handlers[name] = work; }, setPositionState(state) { this.at = state; } };
  globalThis.MediaMetadata ??= class { constructor(what) { Object.assign(this, what); } };
  const doc = page(session);
  const voice = new Player(doc, "AUDIO", { dataset: { title: "Voice message" } });
  voice.play();
  assert.deepEqual([session.metadata.title, session.metadata.artist, session.playbackState], ["Voice message", "INChat", "playing"]);
  session.handlers.pause(); assert.deepEqual([voice.paused, session.playbackState], [true, "paused"]);
  session.handlers.play(); assert.deepEqual([voice.paused, session.playbackState], [false, "playing"]);
  session.handlers.seekforward({}); assert.equal(voice.currentTime, 10);
  session.handlers.seekto({ seekTime: 42 }); assert.equal(voice.currentTime, 42);
  doc.tell("ended", voice); assert.deepEqual([session.metadata, session.playbackState], [null, "none"]);
  const secret = new Player(doc, "AUDIO", { dataset: { title: "wedding song.mp3" }, closest: (what) => what === "[data-secret]" ? {} : null });
  secret.play(); assert.equal(session.metadata.title, "INChat", "a locked chat does not name its files"); secret.pause(); doc.tell("ended", secret);
  doc.calling = true; voice.play(); assert.equal(session.metadata, null, "during a call the phone shows the call");
});

test("nothing can be selected, copied, dragged or saved, except where a person writes", () => {
  const doc = new Page();
  keepWhole(doc);
  const refused = (name, writes) => { const event = new Event(name, { cancelable: true }); Object.defineProperty(event, "target", { value: { closest: (what) => writes && what.includes("textarea") ? {} : null } }); doc.dispatchEvent(event); return event.defaultPrevented; };
  for (const name of ["contextmenu", "selectstart", "copy", "cut", "dragstart"]) assert.deepEqual([refused(name, false), refused(name, true)], [true, false], name);
});

test("the ringing of a call is silenced and brought back, as often as wanted", () => {
  assert.equal(ringsNow(null, "c1", true), true);
  assert.equal(ringsNow({ id: "c1", on: false }, "c1", true), false);
  assert.equal(ringsNow({ id: "c1", on: true }, "c1", true), true);
  assert.equal(ringsNow({ id: "c1", on: false }, "c2", true), true, "the next call rings");
  assert.equal(ringsNow({ id: "c1", on: true }, "c1", false), true, "turned on for this call although the setting is off");
});

test("taps on a film: the middle plays and pauses at once, two on a side skip ten seconds, more taps skip on", () => {
  const taps = filmTaps();
  assert.equal(taps.tap(0.5, 1000), "toggle");
  assert.equal(taps.tap(0.9, 2000), "wait", "it may become two");
  assert.equal(taps.tap(0.9, 2180), "forward");
  assert.equal(taps.tap(0.9, 2500), "forward", "a third tap goes on");
  assert.equal(taps.tap(0.1, 4000), "wait");
  assert.equal(taps.tap(0.12, 4200), "back");
  assert.equal(taps.tap(0.1, 6000), "wait");
  assert.equal(taps.tap(0.9, 6100), "wait", "the other side is another tap");
  assert.equal(taps.tap(0.1, 8000), "wait");
  assert.equal(taps.tap(0.1, 9000), "wait", "too late for two");
});

test("a chat opens where it was left only when the person comes back to it", () => {
  const left = { at: 5000, message: "17", top: 140 };
  keepPlace("anil", left);
  assert.equal(placeOf("anil"), null, "opened from the list it shows the newest message");
  comeBackTo("anil");
  assert.deepEqual(placeOf("anil"), left);
  assert.equal(placeOf("siva"), null);
  arrived();
  assert.equal(placeOf("anil"), null);
  keepPlace("anil", null); comeBackTo("anil");
  assert.equal(placeOf("anil"), null, "it stood at the end, so it opens at the end");
});
