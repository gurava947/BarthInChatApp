// What a person sees of encryption in a chat: one small mark, and one small switch. Drawn by the app's own components.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after, before } from "node:test";
import { build } from "vite";
import { contrast } from "../src/theme/own.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
let folder, app;
before(async () => {
  folder = await mkdtemp(join(root, "node_modules/.look-"));
  await writeFile(join(folder, "entry.tsx"), `import { renderToStaticMarkup } from "react-dom/server";
import { SealButton, SealMark } from "../../src/components/Chats/Sealed";
export const mark = () => renderToStaticMarkup(<SealMark onOpen={() => undefined} />);
export const turning = (on: boolean) => renderToStaticMarkup(<SealButton on={on} onClick={() => undefined} />);`);
  await build({ root, configFile: false, logLevel: "error", publicDir: false, esbuild: { jsx: "automatic" }, build: { ssr: join(folder, "entry.tsx"), outDir: join(folder, "out"), minify: false, rollupOptions: { output: { entryFileNames: "entry.js" } } } });
  // Some files listen to the page as soon as they load.
  globalThis.document ??= Object.assign(new EventTarget(), { documentElement: { dataset: {} } });
  globalThis.location ??= new URL("https://inchat.test/");
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.window ??= Object.assign(new EventTarget(), { document, location, localStorage, matchMedia: () => Object.assign(new EventTarget(), { matches: false }) });
  app = await import(pathToFileURL(join(folder, "out/entry.js")));
});
after(() => rm(folder, { recursive: true, force: true }));
const words = (html) => html.replace(/<span class="material-symbols[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "|").split("|").filter(Boolean);

test("the mark in the chat is one short line that opens the code", () => {
  const html = app.mark();
  assert.deepEqual(words(html), ["End-to-end encryption on"]);
  assert.match(html, /<button[^>]*type="button"/);
});

test("the switch is a small lock, and its whole row is the button", () => {
  const on = app.turning(true);
  assert.match(on, /<button[^>]*role="switch"[^>]*aria-checked="true"[^>]*aria-label="End-to-end encryption"/);
  assert.equal(on.match(/<button/g).length, 1);
  assert.deepEqual(words(on), ["End-to-end encryption", "Only people in this chat can read it."]);
  const off = app.turning(false);
  assert.match(off, /aria-checked="false"/);
  assert.deepEqual(words(off), ["End-to-end encryption", "The INChat server can read what is sent."]);
});

test("the words on the gold mark can be read", async () => {
  const css = await readFile(join(root, "src/components/Chats/sealed.css"), "utf8");
  const colour = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))?.[1];
  for (const gold of ["seal-gold", "seal-gold-deep"]) assert.ok(contrast(colour("seal-ink"), colour(gold)) >= 7, gold);
});
