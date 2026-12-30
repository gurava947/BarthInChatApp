// What a person sees of films, reels and posts in a chat: INChat's own buttons, never the browser's.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after, before } from "node:test";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
let folder, app;
before(async () => {
  folder = await mkdtemp(join(root, "node_modules/.look-"));
  await writeFile(join(folder, "entry.tsx"), `import { renderToStaticMarkup } from "react-dom/server";
import { SocialProvider } from "../../src/components/Social/context";
import { SharedPost } from "../../src/components/Chats/MessageContent";
import { VideoPlayer } from "../../src/components/Chats/VideoPlayer";
export const shared = (post: any) => renderToStaticMarkup(<SocialProvider value={{} as any}><SharedPost post={post} /></SocialProvider>);
export const film = () => renderToStaticMarkup(<VideoPlayer src="/v" label="Diwali.mp4" />);`);
  await build({ root, configFile: false, logLevel: "error", publicDir: false, esbuild: { jsx: "automatic" }, build: { ssr: join(folder, "entry.tsx"), outDir: join(folder, "out"), minify: false, rollupOptions: { output: { entryFileNames: "entry.js" } } } });
  globalThis.document ??= Object.assign(new EventTarget(), { documentElement: { dataset: {} } });
  globalThis.HTMLVideoElement ??= class {};
  globalThis.location ??= new URL("https://inchat.test/");
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.window ??= Object.assign(new EventTarget(), { document, location, localStorage, matchMedia: () => Object.assign(new EventTarget(), { matches: false }) });
  app = await import(pathToFileURL(join(folder, "out/entry.js")));
});
after(() => rm(folder, { recursive: true, force: true }));

test("a reel sent in a chat is one button with its picture and its author, not a player", () => {
  const html = app.shared({ id: "p1", kind: "reel", authorName: "Anil", caption: "Diwali lights", media: { id: "m1", name: "v.mp4", url: "/v", mimeType: "video/mp4", sizeBytes: 9 } });
  assert.equal(html.match(/<button/g).length, 1);
  assert.match(html, /^<button type="button" class="shared-post is-reel"[^>]*aria-label="Open the reel by Anil"/);
  assert.doesNotMatch(html, /<video/);
  assert.match(html, /<strong>Anil<\/strong><small>Diwali lights<\/small>/);
});

test("one that was taken down says so and cannot be opened", () => {
  const html = app.shared(null);
  assert.match(html, /Post removed/);
  assert.doesNotMatch(html, /<button/);
});

test("the film player has its own buttons, each with a name, and offers no download", () => {
  const html = app.film();
  const names = [...html.matchAll(/<(?:button|input)[^>]*aria-label="([^"]+)"/g)].map((found) => found[1]);
  assert.deepEqual(names, ["Back 10 seconds", "Play video", "Forward 10 seconds", "Position in the video", "Turn sound off"]);
  assert.doesNotMatch(html, /<video[^>]*\scontrols(=|\s|>)/);
  assert.match(html, /controlsList="nodownload/i);
});

test("the browser's own player is used nowhere", async () => {
  const files = (await readdir(join(root, "src"), { recursive: true })).filter((name) => name.endsWith(".tsx"));
  for (const name of files) for (const [tag] of (await readFile(join(root, "src", name), "utf8")).matchAll(/<(video|audio)\b[^\n]*/g)) assert.doesNotMatch(tag, /\scontrols(=|\s|>)/, name);
});

test("a list of shadows never gets the word none, which would take all of them away", async () => {
  const files = (await readdir(join(root, "src"), { recursive: true })).filter((name) => name.endsWith(".css"));
  const css = (await Promise.all(files.map((name) => readFile(join(root, "src", name), "utf8")))).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
  const inLists = new Set([...css.matchAll(/box-shadow:([^;}]*)/g)].filter(([, value]) => value.replace(/\([^()]*\)/g, (part) => part.replaceAll(",", " ")).includes(",")).flatMap(([, value]) => [...value.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name)));
  assert.ok(inLists.has("--bar-edge"));
  for (const name of inLists) assert.doesNotMatch(css, new RegExp(`${name}:\\s*none`), name);
});

test("chats that are chosen stand 3 px apart, above and below", async () => {
  const kit = await readFile(join(root, "src/theme/kit.css"), "utf8");
  assert.match(kit, /\.is-chats-page \.chat-list \{[^}]*gap: 3px/);
});

test("no rule reads a part of a class name: each class that changed would restyle the whole page", async () => {
  const files = (await readdir(join(root, "src"), { recursive: true })).filter((name) => name.endsWith(".css"));
  for (const name of files) assert.doesNotMatch((await readFile(join(root, "src", name), "utf8")).replace(/\/\*[\s\S]*?\*\//g, ""), /\[class[*^$|~]=/, name);
});
