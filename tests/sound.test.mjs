// The sound of reels and feed videos, and what a page of the installed app may ask the phone for.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const saved = new Map();
let events = new EventTarget();
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, String(value)), removeItem: (key) => void saved.delete(key) };
globalThis.addEventListener = (...all) => events.addEventListener(...all);
globalThis.removeEventListener = (...all) => events.removeEventListener(...all);
beforeEach(() => { saved.clear(); events = new EventTarget(); });

let opened = 0;
/** The module as it is after INChat was opened again. */
const open = () => import(`../src/utils/videoSound.ts?opened=${opened += 1}`);

test("sound that was turned on once is on again for reels the next time, and the feed starts silent", async () => {
  const first = await open();
  assert.deepEqual([first.hasSound("reels"), first.hasSound("feed")], [false, false], "a new phone starts silent");
  first.setSound(true);
  assert.deepEqual([first.hasSound("reels"), first.hasSound("feed")], [true, true], "one switch while INChat is open");
  const next = await open();
  assert.deepEqual([next.hasSound("reels"), next.hasSound("feed")], [true, false]);
  next.setSound(false);
  assert.equal((await open()).hasSound("reels"), false, "turned off is remembered too");
});

test("a browser that refuses sound gets it with the first tap", async () => {
  const sound = await open();
  sound.setSound(true);
  let told = 0;
  sound.onSound(() => { told += 1; });
  sound.soundRefused();
  assert.equal(sound.hasSound("reels"), false, "the button says what is heard");
  assert.equal(told, 1);
  events.dispatchEvent(new Event("pointerup"));
  assert.equal(sound.hasSound("reels"), true);
  assert.equal(told, 2);
  events.dispatchEvent(new Event("pointerup"));
  assert.equal(told, 2, "it waits for one tap only");

  sound.soundRefused();
  assert.equal((await open()).hasSound("reels"), true, "a refusal is not a choice of the person");
  sound.setSound(!sound.hasSound("reels"));
  assert.equal(sound.hasSound("reels"), true, "the button itself turns it on");

  const silent = await open();
  silent.setSound(false);
  silent.soundRefused();
  events.dispatchEvent(new Event("pointerup"));
  assert.equal(silent.hasSound("reels"), false, "a tap turns nothing on that was off");
});

test("a tap on a button is left to that button", async () => {
  const sound = await open();
  sound.setSound(true);
  sound.soundRefused();
  const onButton = (type) => { const event = new Event(type); Object.defineProperty(event, "target", { value: { closest: () => ({}) } }); return event; };
  events.dispatchEvent(onButton("pointerup"));
  assert.equal(sound.hasSound("reels"), false, "or the click that follows would turn it off again");
  events.dispatchEvent(onButton("click"));
  assert.equal(sound.hasSound("reels"), true);
});

test("the volume keys of a keyboard turn the sound of a reel on and off", async () => {
  const sound = await open();
  assert.equal(sound.soundKey("AudioVolumeUp"), true);
  assert.equal(sound.hasSound("reels"), true);
  sound.soundKey("AudioVolumeUp");
  assert.equal(sound.hasSound("reels"), true, "louder still: it stays on");
  sound.soundKey("AudioVolumeDown");
  assert.equal(sound.hasSound("reels"), true, "a page is not told when the volume reaches nothing");
  sound.soundKey("AudioVolumeMute");
  assert.equal(sound.hasSound("reels"), false);
  sound.soundKey("AudioVolumeMute");
  assert.equal(sound.hasSound("reels"), true, "the computer is not silent any more, so the reel is not either");
  sound.setSound(false);
  sound.soundKey("AudioVolumeMute");
  assert.equal(sound.hasSound("reels"), false, "turned off with the button: the mute key does not turn it on");
  assert.equal(sound.soundKey("ArrowDown"), false);
});

test("only the Android app itself is asked to open the phone's own lists", async () => {
  const phone = (agent, standalone) => {
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: agent, platform: "Linux", maxTouchPoints: 5 }, configurable: true });
    globalThis.window = { matchMedia: () => ({ matches: standalone }) };
  };
  const { androidApp } = await import("../src/utils/androidApp.ts");
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 8) Chrome/143 Mobile";
  phone(android, true);
  assert.equal(androidApp(), 0, "put on the home screen from Chrome: there is no INChat app to open");
  saved.set("inchat-android-app", "8");
  assert.equal(androidApp(), 8);
  phone(android, false);
  assert.equal(androidApp(), 0, "a tab of the browser is not the app");
  phone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143", true);
  assert.equal(androidApp(), 0);
  delete globalThis.window;
});
