// Locks on single chats and pages: what is shut, what opens it, when it shuts again, and what others may read meanwhile.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after } from "node:test";
import { build } from "vite";

const kept = new Map(), state = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) };
const classes = new Set();
let playing = false;
globalThis.document = Object.assign(new EventTarget(), { hidden: false, documentElement: { classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) } }, querySelectorAll: () => playing ? [{ paused: false }] : [] });
globalThis.HTMLInputElement ??= class {};
const cache = { put: async (name, answer) => { state.set(name, await answer.json()); } };
globalThis.caches = { open: async () => cache };
globalThis.window = Object.assign(new EventTarget(), { caches: globalThis.caches, setInterval: () => 0, setTimeout, clearTimeout, matchMedia: () => Object.assign(new EventTarget(), { matches: false }) });
globalThis.location ??= window.location = new URL("https://inchat.test/");
const root = fileURLToPath(new URL("..", import.meta.url));
const folder = await mkdtemp(join(root, "node_modules/.locks-"));
after(() => rm(folder, { recursive: true, force: true }));
await writeFile(join(folder, "entry.ts"), `export * from "../../src/utils/locks"; export { keepOpenWhile } from "../../src/utils/lock";`);
await build({ root, configFile: false, logLevel: "error", publicDir: false, build: { ssr: join(folder, "entry.ts"), outDir: join(folder, "out"), minify: false, rollupOptions: { output: { entryFileNames: "entry.js" } } } });
const locks = await import(pathToFileURL(join(folder, "out/entry.js")));
const { keepOpenWhile } = locks;
const look = (hidden) => { document.hidden = hidden; document.dispatchEvent(new Event("visibilitychange")); };
const away = () => { look(true); look(false); };
const { chatKey, pageKey, isShut, hides, tryCode, openItem } = locks;

test("a locked chat is shut until the right number, and only the hash of the number is kept", async () => {
  locks.locksFor("me");
  await locks.setCode("pin", "2468");
  locks.lockItem(chatKey("anil"));
  assert.deepEqual([isShut(chatKey("anil")), isShut(chatKey("siva"))], [true, false]);
  assert.ok(![...kept.values()].join().includes("2468"));
  assert.equal(await tryCode("1111"), false);
  assert.equal(await tryCode("2468"), true);
  assert.equal(isShut(chatKey("anil")), true, "the right number alone opens nothing: the screen says what it opens");
  openItem(chatKey("anil"));
  assert.equal(isShut(chatKey("anil")), false);
  assert.equal(hides("anil"), true, "its words still stand nowhere outside the chat");
  assert.equal(hides("siva"), false);
});

test("it shuts again when INChat is left", () => {
  away();
  assert.equal(isShut(chatKey("anil")), true);
});

test("choosing a photo and a call are not leaving; a voice message plays to its end behind the lock", () => {
  openItem(chatKey("anil"));
  document.dispatchEvent(Object.assign(new Event("click"), {}));
  const input = new HTMLInputElement(); input.type = "file";
  const press = new Event("click"); Object.defineProperty(press, "target", { value: input }); document.dispatchEvent(press);
  away();
  assert.equal(isShut(chatKey("anil")), false, "a photo was chosen");
  let calling = true; keepOpenWhile(() => calling);
  away();
  assert.equal(isShut(chatKey("anil")), false, "in a call");
  look(true); calling = false; look(false);
  assert.equal(isShut(chatKey("anil")), true, "the call ended meanwhile");
  openItem(chatKey("anil")); playing = true;
  look(true);
  assert.deepEqual([isShut(chatKey("anil")), classes.has("is-veiled")], [false, true], "the sound goes on, nothing is seen");
  playing = false; look(false);
  assert.deepEqual([isShut(chatKey("anil")), classes.has("is-veiled")], [true, false]);
});

test("a password instead of a number; five wrong ones make the next wait", async () => {
  await locks.setCode("password", "mango tree");
  assert.equal(locks.locksNow().kind, "password");
  for (let n = 0; n < 5; n += 1) assert.equal(await tryCode("wrong"), false);
  assert.ok(locks.locksNow().waitUntil > Date.now() + 20_000);
  assert.equal(await tryCode("mango tree"), false, "it waits, also for the right one");
  const now = Date.now; Date.now = () => now() + 40_000;
  try { assert.equal(await tryCode("mango tree"), true); } finally { Date.now = now; }
  assert.equal(locks.locksNow().waitUntil, 0);
});

test("a locked page is shut by itself; with Messages locked no chat says anything outside", () => {
  locks.lockItem(pageKey("Reels"));
  assert.deepEqual([isShut(pageKey("Reels")), isShut(pageKey("Home"))], [true, false]);
  openItem(pageKey("Reels"));
  assert.deepEqual([isShut(pageKey("Reels")), isShut(chatKey("anil"))], [false, true], "each opens alone");
  locks.lockItem(pageKey("Chats"));
  assert.equal(hides("siva"), true);
  locks.unlockItem(pageKey("Chats"));
  assert.equal(hides("siva"), false);
});

test("the service worker learns which chats say nothing, and nothing else", async () => {
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(state.get("/locks"), { me: { chats: ["anil"], all: false } });
});

test("another account on this device has its own locks; signing out takes only one's own", async () => {
  locks.locksFor("sister");
  assert.deepEqual([locks.locksNow().on, isShut(chatKey("anil"))], [false, false]);
  await locks.setCode("pin", "135790"); locks.lockItem(pageKey("Settings"));
  locks.locksFor("me");
  assert.equal(isShut(chatKey("anil")), true);
  locks.dropLocks("me");
  assert.deepEqual([locks.locksNow().on, isShut(chatKey("anil"))], [false, false]);
  locks.locksFor("sister");
  assert.equal(isShut(pageKey("Settings")), true);
});
