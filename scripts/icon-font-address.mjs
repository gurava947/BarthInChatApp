// Gives the icon font an address made from what is in it (?v=…), in every file that names it. A phone keeps a font under
// its address, so a font that changed under the old one is never asked for: new icons then show as pieces of their names.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const version = createHash("sha256").update(await readFile(new URL("public/fonts/material-symbols-rounded.woff2", root))).digest("hex").slice(0, 8);
for (const path of ["index.html", "src/index.css", "public/service-worker.js"]) {
  const file = new URL(path, root);
  const before = await readFile(file, "utf8");
  const after = before.replace(/(material-symbols-rounded\.woff2\?v=)[\w-]+/g, `$1${version}`);
  if (!after.includes(`woff2?v=${version}`)) throw new Error(`${path} does not name the icon font.`);
  if (after !== before) await writeFile(file, after);
}
console.log(`The icon font is at ?v=${version}.`);
