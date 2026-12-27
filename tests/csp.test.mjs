import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { contentSecurityPolicy } from "../server/csp.mjs";

test("the page allows no inline scripts and nobody else's", async () => {
  const [html, vercel] = await Promise.all([readFile("index.html", "utf8"), readFile("vercel.json", "utf8")]);
  const everywhere = JSON.parse(vercel).headers.find((rule) => rule.source === "/(.*)").headers;
  assert.equal(everywhere.find((header) => header.key === "Content-Security-Policy")?.value, contentSecurityPolicy);
  assert.match(contentSecurityPolicy, /script-src 'self' 'wasm-unsafe-eval';/);
  assert.equal([...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)].length, 0, "inline script");
  assert.equal([...html.matchAll(/\son[a-z]+=/g)].length, 0, "inline handler");
  for (const [, source] of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) assert.match(source, /^\/[^/]/);
});
