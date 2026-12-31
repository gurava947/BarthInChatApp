// Goes through the admin's page in a real browser against a local server, and keeps pictures of the screens.
// Local test accounts only: npm run build && node tests/browser/admin.mjs <folder for the pictures>
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { startWorld } from "../helpers/e2ee.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const folder = process.argv[2] ?? "/tmp/admin-look";
mkdirSync(folder, { recursive: true });
const world = await startWorld({ port: 3005, env: { INCHAT_ADMIN_EMAIL: "boss@test.app" } });
const site = world.base.replace(/\/api$/, "");
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const problems = [];
const step = (words) => console.log(`ok  ${words}`);
try {
  const person = async (name) => { const email = `${name}@test.app`; const { body } = await world.call({ email }, "POST", "/login", { name, email }); return { name, email, id: body.user.id }; };
  const [boss, anil, bhavya] = [await person("boss"), await person("anil"), await person("bhavya")];
  await world.connect(anil, bhavya);
  const made = await world.call(bhavya, "POST", "/feed", { userId: bhavya.id, kind: "post", caption: "Win a free phone, send me your code" });
  await world.call(anil, "POST", "/reports", { userId: anil.id, targetId: `post:${made.body.post.id}`, reason: "Scam or fraud", details: "" });
  await world.call(bhavya, "POST", "/feed", { userId: bhavya.id, kind: "post", caption: "A second post" });

  const open = async (who, size = { width: 390, height: 844 }) => {
    const secret = randomBytes(32).toString("base64url");
    const { body: link } = await world.call(who, "POST", "/link", { proof: createHash("sha256").update(secret).digest("hex") });
    await world.call(who, "POST", `/link/${link.id}/approve`, { number: link.number });
    const { body: { token } } = await world.call(who, "POST", `/link/${link.id}/claim`, { secret });
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: size.width < 700, permissions: ["microphone", "camera"] });
    await context.addInitScript((key) => { if (!sessionStorage.getItem("came")) { localStorage.setItem("inchat-linked-key", key); sessionStorage.setItem("came", "1"); } }, token);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    page.on("console", (line) => { if (line.type() === "error") problems.push(`${who.name}: ${line.text().slice(0, 300)}`); });
    page.on("pageerror", (error) => problems.push(`${who.name}: ${error.message}`));
    await page.goto(site);
    await page.locator(".bottom-nav button").first().waitFor();
    await page.waitForTimeout(3500);
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: `${folder}/${name}.png` });
  const settings = async (page) => {
    await page.locator(".bottom-nav button").last().click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: /settings/i }).first().click();
    await page.locator(".settings-hero").waitFor();
    await page.waitForTimeout(500);
  };

  const a = await open(anil);
  await settings(a);
  assert.equal(await a.locator(".setting-row", { hasText: "People, reports, stopped accounts" }).count(), 0);
  step("another account has no Admin row in Settings");

  const b = await open(boss);
  await settings(b);
  await shot(b, "1-settings");
  await b.locator(".setting-row", { hasText: "People, reports, stopped accounts" }).click();
  await b.locator(".admin-report").first().waitFor();
  await b.waitForTimeout(600);
  await shot(b, "2-admin");
  step("the admin page opens with counts and the report");

  await b.locator(".admin-report").getByRole("button", { name: "Take away" }).click();
  await b.waitForTimeout(500);
  await shot(b, "3-ask");
  await b.locator(".tg-sheet, .sheet, [role=dialog]").last().getByRole("button", { name: "Take away" }).click();
  await b.getByText("Nothing is waiting.").waitFor();
  assert.ok(!JSON.stringify((await world.call(anil, "GET", `/bootstrap?userId=${anil.id}`)).body.feed).includes("free phone"));
  step("a reported post is taken away");

  await b.getByPlaceholder("Name or username").fill("ani");
  await b.waitForTimeout(900);
  assert.equal(await b.locator(".admin-panel .setting-row").count(), 1);
  await b.locator(".admin-panel .setting-row").first().click();
  await b.waitForTimeout(500);
  await shot(b, "4-person");
  await b.getByRole("button", { name: "Send a message" }).click();
  await b.locator(".composer textarea").waitFor();
  await b.waitForTimeout(2500);
  await b.locator(".composer textarea").fill("Hello from INChat");
  await b.getByLabel("Send message").click();
  await b.waitForTimeout(2500);
  await shot(b, "5-chat-admin");
  assert.equal(await b.locator(".conversation-call-action").count(), 2);
  step("the admin writes to someone who was not asked, and has the call buttons there");

  await a.locator(".mobile-back, [aria-label=Back]").first().click().catch(() => undefined);
  await a.reload();
  await a.waitForTimeout(4000);
  await a.locator(".bottom-nav button").nth(2).click();
  await a.waitForTimeout(900);
  await shot(a, "6-list-other");
  await a.locator("[data-chat-item-id]").filter({ hasText: "boss" }).first().click();
  await a.waitForTimeout(2500);
  await shot(a, "7-chat-other");
  assert.equal(await a.locator(".conversation-head .admin-mark").count(), 1);
  assert.ok(await a.getByText("Hello from INChat").last().isVisible());
  await a.locator(".composer textarea").fill("Hello admin");
  await a.getByLabel("Send message").click();
  await a.waitForTimeout(2500);
  assert.ok(await b.getByText("Hello admin").last().isVisible());
  step("the other person sees the Admin mark, reads it and answers");

  // One rings, the other answers, both talk for a moment (sound and picture come from the test browser), one hangs up.
  const talk = async (from, to, kind, name) => {
    await from.getByLabel(new RegExp(`^Start ${kind} call with`)).first().click();
    const answer = to.locator(".call-overlay").getByRole("button", { name: /answer|accept/i }).first();
    await answer.waitFor({ timeout: 15000 });
    await to.waitForTimeout(900);
    await shot(to, `${name}-rings`);
    const marked = await to.locator(".call-overlay .admin-mark").count();
    await answer.click();
    for (const page of [from, to]) await page.locator(".call-duration-pill").first().waitFor({ timeout: 20000 });
    await from.waitForTimeout(2500);
    const heard = await Promise.all([from, to].map((page) => page.evaluate(() => [...document.querySelectorAll("audio, video")].filter((item) => item.srcObject?.getAudioTracks().some((track) => track.readyState === "live" && !track.muted)).length)));
    assert.ok(heard.every((count) => count > 0), `sound on both sides: ${heard}`);
    if (kind === "video") assert.ok(await to.locator("video.remote-video").evaluate((item) => item.videoWidth > 0 && item.currentTime > 0), "a moving picture");
    await shot(to, `${name}-talks`);
    await from.getByRole("button", { name: /end call|hang up/i }).first().click();
    for (const page of [from, to]) await page.locator(".call-overlay").waitFor({ state: "detached" });
    await from.waitForTimeout(1200);
    return marked;
  };
  assert.equal(await talk(b, a, "audio", "11-voice"), 1);
  step("the admin calls by voice, and the phone that rings says Admin");
  assert.equal(await talk(a, b, "video", "12-video"), 0);
  step("the other person calls the admin by video");

  await b.reload();
  await b.waitForTimeout(3500);
  await settings(b);
  await b.locator(".setting-row", { hasText: "People, reports, stopped accounts" }).click();
  await b.locator(".admin-panel .setting-row", { hasText: "anil" }).click();
  await b.getByRole("button", { name: "Stop account" }).click();
  await b.waitForTimeout(500);
  await b.getByRole("button", { name: "Stop", exact: true }).click();
  await b.locator(".admin-stopped").waitFor();
  await shot(b, "8-stopped");
  await a.waitForTimeout(2500);
  if (await a.locator(".bottom-nav").count()) { await a.reload(); await a.waitForTimeout(4000); }
  await shot(a, "9-shut-out");
  assert.equal(await a.locator(".bottom-nav").count(), 0);
  assert.ok(await a.getByText("This account was stopped by INChat.").first().isVisible());
  step("a stopped account is shut out and told why");

  await b.locator(".admin-panel .setting-row", { hasText: "anil" }).click();
  await b.getByRole("button", { name: "Let in again" }).click();
  await b.waitForTimeout(1500);
  assert.equal(await b.locator(".admin-stopped").count(), 0);
  const again = await open(anil);
  assert.ok(await again.locator(".bottom-nav").count());
  step("let in again, it opens");

  const wide = await open(boss, { width: 1280, height: 800 });
  await wide.evaluate(() => localStorage.length);
  await shot(wide, "10-wide");
  if (problems.length) console.log(`\nIn the consoles:\n${[...new Set(problems)].join("\n")}`);
} finally {
  await browser.close();
  await world.stop();
}
