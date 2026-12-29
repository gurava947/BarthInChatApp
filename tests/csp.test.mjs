import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { contentSecurityPolicy } from "../server/csp.mjs";

test("the page allows no inline scripts and nobody else's", async () => {
  const [html, install, vercel] = await Promise.all([readFile("index.html", "utf8"), readFile("get/index.html", "utf8"), readFile("vercel.json", "utf8")]);
  const everywhere = JSON.parse(vercel).headers.find((rule) => rule.source === "/(.*)").headers;
  assert.equal(everywhere.find((header) => header.key === "Content-Security-Policy")?.value, contentSecurityPolicy);
  assert.match(contentSecurityPolicy, /script-src 'self' 'wasm-unsafe-eval';/);
  // The install page (/get) too: its inline scripts were blocked, so it stayed white and without its buttons.
  for (const page of [html, install]) {
    assert.equal([...page.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].length, 0, "inline script");
    assert.equal([...page.matchAll(/\son[a-z]+=/g)].length, 0, "inline handler");
    for (const [, source] of page.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) assert.match(source, /^\/[^/]/);
  }
});

test("Vercel is sent every page the build starts from", async () => {
  // .vercelignore leaves out everything it does not name: the build failed there when get/ was missing.
  const [ignore, config] = await Promise.all([readFile(".vercelignore", "utf8"), readFile("vite.config.ts", "utf8")]);
  const sent = ignore.split(/\r?\n/).filter((line) => line.startsWith("!/")).map((line) => line.slice(2));
  const pages = JSON.parse(/input: (\[[^\]]+\])/.exec(config)[1]);
  assert.equal(pages.length, 2);
  for (const page of pages) assert.ok(sent.includes(page.split("/")[0]), `${page} is not uploaded`);
});
