// Downloads a Material Symbols Rounded font that holds only the icons listed in
// src/components/Icon/Icon.tsx and src/components/Social/Glyph.tsx, and saves it to public/fonts. Run it after adding an icon:
//   npm run icons:font
import { readFile, writeFile, mkdir } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const names = [...new Set((await Promise.all(["src/components/Icon/Icon.tsx", "src/components/Social/Glyph.tsx"].map(async (file) => {
  const source = await readFile(new URL(file, root), "utf8");
  const table = source.slice(source.indexOf("const ligatures"), source.indexOf("\n}", source.indexOf("const ligatures")));
  return [...table.matchAll(/:\s*"([a-z0-9_]+)"/g)].map((match) => match[1]);
}))).flat())].sort();
if (!names.length) throw new Error("No icon names found");

const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const cssUrl = `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,300..700,0..1,0&icon_names=${names.join(",")}&display=block`;
const css = await (await fetch(cssUrl, { headers: { "user-agent": userAgent } })).text();
const fontUrl = css.match(/url\((https:[^)]+)\)\s*format\('woff2'\)/)?.[1];
if (!fontUrl) throw new Error(`Google Fonts did not return a woff2 file:\n${css.slice(0, 400)}`);
const font = Buffer.from(await (await fetch(fontUrl)).arrayBuffer());

await mkdir(new URL("public/fonts/", root), { recursive: true });
await writeFile(new URL("public/fonts/material-symbols-rounded.woff2", root), font);
console.log(`Saved ${names.length} icons, ${Math.round(font.length / 1024)} KB.`);
