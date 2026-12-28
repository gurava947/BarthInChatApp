// Opens two people's INChat in a real browser against a local server with encryption on, and keeps pictures of the screens.
// Local test accounts only: npm run build && node tests/browser/look.mjs <folder for the pictures>
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { startWorld } from "../helpers/e2ee.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const folder = process.argv[2] ?? "/tmp/look";
mkdirSync(folder, { recursive: true });
const world = await startWorld({ port: 3005 });
const site = world.base.replace(/\/api$/, "");
const browser = await chromium.launch();
const patience = 9000;
const problems = [];
try {
  const person = async (name) => { const email = `${name}@test.app`; const { body } = await world.call({ email }, "POST", "/login", { name, email }); return { name, email, id: body.user.id }; };
  const [anna, ravi] = [await person("anna"), await person("ravi")];
  await world.connect(anna, ravi);
  const open = async (who) => {
    const secret = randomBytes(32).toString("base64url");
    const { body: link } = await world.call(who, "POST", "/link", { proof: createHash("sha256").update(secret).digest("hex") });
    await world.call(who, "POST", `/link/${link.id}/approve`, { number: link.number });
    const { body: { token } } = await world.call(who, "POST", `/link/${link.id}/claim`, { secret });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await context.addInitScript((key) => localStorage.setItem("inchat-linked-key", key), token);
    const page = await context.newPage();
    page.setDefaultTimeout(patience);
    page.on("console", (line) => { if (["error", "warning"].includes(line.type())) problems.push(`${who.name}: ${line.text().slice(0, 300)}`); });
    page.on("pageerror", (error) => problems.push(`${who.name}: ${error.message}`));
    await page.goto(site);
    await page.waitForTimeout(6000);
    return page;
  };
  const shot = (page, name) => page.screenshot({ path: `${folder}/${name}.png` });
  const into = async (page, name) => {
    await page.locator(".bottom-nav button").nth(2).click();
    await page.waitForTimeout(700);
    await page.locator("[data-chat-item-id]").filter({ hasText: name }).first().click();
    await page.waitForTimeout(900);
  };
  // By either name: the language of an account follows it to all its phones.
  const write = async (page, text) => { await page.locator(".composer textarea").fill(text); await page.getByLabel(/^(Send message|మెసేజ్ పంపండి)$/).click(); await page.waitForTimeout(900); };
  // An old, plain message first: ravi has never opened this version.
  const a = await open(anna);
  await into(a, "ravi");
  await write(a, "Old message, before encryption");
  const r = await open(ravi);
  await into(r, "anna");
  await a.reload(); await a.waitForTimeout(5000);
  await into(a, "ravi");
  await write(a, "Hello, only you can read this");
  await write(r, "I can read it 👍");
  await a.waitForTimeout(800);
  await shot(a, "2-chat-anna"); await shot(r, "2-chat-ravi");
  // A real photo, drawn here, big enough to need a lighter copy.
  const photo = Buffer.from(await a.evaluate(() => { const c = document.createElement("canvas"); c.width = 2400; c.height = 1800; const x = c.getContext("2d"); for (let i = 0; i < 4000; i++) { x.fillStyle = `hsl(${i % 360} 80% ${30 + i % 50}%)`; x.fillRect((i * 97) % 2400, (i * 61) % 1800, 120, 90); } return c.toDataURL("image/jpeg", 0.95).split(",")[1]; }), "base64");
  await a.locator('input[type="file"]').first().setInputFiles({ name: "holiday.jpg", mimeType: "image/jpeg", buffer: photo });
  await a.waitForTimeout(1200);
  await shot(a, "3-photo-ready");
  const send = a.getByRole("button", { name: /^Send/ }).last();
  if (await send.count()) await send.click().catch((error) => console.log("send photo", error.message.slice(0, 200)));
  await a.waitForTimeout(3500);
  await shot(a, "3-photo-anna"); await shot(r, "3-photo-ravi");
  await a.locator(".sealed-label").first().click().catch((error) => console.log("label", error.message.slice(0, 200)));
  await a.waitForTimeout(1200);
  await shot(a, "4-code");
  await a.getByRole("button", { name: "They are the same" }).click();
  await a.waitForTimeout(900);
  await shot(a, "4-code-checked");
  await a.keyboard.press("Escape");
  // A second phone of anna.
  const a2 = await open(anna);
  await into(a2, "ravi");
  await shot(a2, "5-new-device");
  await a2.locator(".sealed-notice button").first().click();
  await a2.waitForTimeout(500);
  await shot(a2, "5-ways");
  await a2.getByRole("button", { name: "Use my other device" }).click();
  await a.getByRole("button", { name: "Approve" }).waitFor({ timeout: 9000 });
  await shot(a, "6-asked");
  await a.getByRole("button", { name: "Approve" }).click();
  await a.getByRole("button", { name: "Yes, the same" }).waitFor({ timeout: 9000 });
  await a2.getByRole("button", { name: "Yes, the same" }).waitFor({ timeout: 9000 });
  await shot(a, "6-pictures"); await shot(a2, "6-pictures-new");
  await a.getByRole("button", { name: "Yes, the same" }).click();
  await a2.getByRole("button", { name: "Yes, the same" }).click();
  await a2.waitForTimeout(2500);
  await shot(a2, "7-approved");
  await write(r, "Now both your phones get this");
  await a2.waitForTimeout(1200);
  await shot(a2, "7-both");
  // Typing in a long, encrypted chat: how long each key takes to appear.
  const typed = await a.evaluate(async () => {
    const box = document.querySelector('[aria-label="Write a message"]'); box.focus();
    const times = [];
    for (let at = 0; at < 40; at += 1) { const from = performance.now(); document.execCommand("insertText", false, "a"); await new Promise((done) => requestAnimationFrame(() => setTimeout(done))); times.push(performance.now() - from); }
    return times.sort((x, y) => x - y).filter((_, at) => at === 20 || at === 38);
  });
  console.log("typing, middle and slow (ms)", typed);
  // Scrolling a long chat: the gaps between frames.
  await a.evaluate(() => undefined);
  for (let at = 0; at < 25; at += 1) { await a.getByLabel("Write a message").fill(`Line ${at} of a long chat`); await a.getByLabel("Send message").click(); }
  await a.waitForTimeout(4000);
  const gaps = await a.evaluate(async () => {
    const area = document.querySelector(".message-area"); const list = [];
    let before = performance.now();
    for (let at = 0; at < 90; at += 1) { area.scrollTop += at < 45 ? -40 : 40; await new Promise(requestAnimationFrame); const now = performance.now(); list.push(now - before); before = now; }
    return list.sort((x, y) => x - y).filter((_, at) => [45, 85, 89].includes(at));
  });
  console.log("scrolling, middle, 95% and worst frame (ms)", gaps);
  // Settings in Telugu, with the recovery key.
  await a2.evaluate(() => { const name = Object.keys(localStorage).find((key) => { try { return JSON.parse(localStorage.getItem(key))?.language; } catch { return false; } }) ?? "inchat-prefs"; localStorage.setItem(name, JSON.stringify({ ...JSON.parse(localStorage.getItem(name) ?? "{}"), language: "te" })); });
  await a2.reload(); await a2.waitForTimeout(5000);
  await shot(a2, "8-telugu-home");
  await into(a2, "ravi");
  await shot(a2, "8-telugu-chat");
  await a2.locator(".mobile-back").click();
  // Group info, renamed by its owner, and a comment that is deleted, both in Telugu.
  await world.call(anna, "POST", "/groups", { userId: anna.id, name: "Walks", memberIds: [ravi.id] });
  const { body: { post } } = await world.call(anna, "POST", "/feed", { userId: anna.id, kind: "post", caption: "A post with a comment" });
  await world.call(ravi, "POST", `/feed/${post.id}/comments`, { userId: ravi.id, body: "Take this away" });
  await a2.waitForTimeout(1500);
  await into(a2, "Walks");
  await a2.locator(".more-contact").click(); await a2.waitForTimeout(400);
  await shot(a2, "8-group-menu");
  await a2.locator(".chat-more-menu button").first().click(); await a2.waitForTimeout(700);
  await a2.locator(".tg-sheet input.tg-field").fill("Morning walks");
  await a2.locator(".tg-sheet .is-primary").click(); await a2.waitForTimeout(1200);
  await shot(a2, "8-group-info");
  console.log("the group is renamed:", (await a2.locator(".conversation-contact-info strong").innerText()) === "Morning walks");
  await a2.keyboard.press("Escape"); await a2.waitForTimeout(500);
  await a2.locator(".mobile-back").click();
  await a2.locator(".bottom-nav button").first().click(); await a2.waitForTimeout(900);
  await a2.locator(".so-view-comments").first().click(); await a2.waitForTimeout(900);
  await shot(a2, "8-comments");
  await a2.locator(".so-comment button").last().click(); await a2.waitForTimeout(500);
  await shot(a2, "8-comment-delete");
  await a2.locator(".confirm-accept").click(); await a2.waitForTimeout(1200);
  console.log("comments left:", await a2.locator(".so-comment").count());
  await a2.keyboard.press("Escape"); await a2.waitForTimeout(500);
  await a2.locator(".bottom-nav button").last().click(); await a2.waitForTimeout(700);
  await a2.getByRole("button", { name: "Settings" }).click(); await a2.waitForTimeout(900);
  await shot(a2, "8-settings");
  await a2.getByText(/Privacy and security|గోప్యత/).first().click(); await a2.waitForTimeout(900);
  await a2.locator(".sealed-settings").scrollIntoViewIfNeeded();
  await shot(a2, "9-keys");
  await a2.locator(".sealed-settings .primary-button").click(); await a2.waitForTimeout(1500);
  await shot(a2, "9-recovery");
  const key = await a2.locator(".sealed-key").innerText();
  await a2.locator(".sealed-check input").check();
  await a2.locator(".sealed-sheet .primary-button").click();
  // A third phone comes in with the recovery key alone.
  const a3 = await open(anna);
  await into(a3, "ravi");
  await a3.locator(".sealed-notice button").first().click();
  await a3.locator(".sealed-ways button").nth(1).click();
  await a3.locator(".sealed-key-input").fill(key);
  await a3.locator(".sealed-sheet .primary-button").click();
  await a3.waitForTimeout(3000);
  await shot(a3, "10-recovered");
  // Ravi starts over on a new phone: anna is warned before anything is sent.
  const r2 = await open(ravi);
  await into(r2, "anna");
  await r2.locator(".sealed-notice button").first().click();
  await r2.getByRole("button", { name: "I have neither" }).click(); await r2.waitForTimeout(600);
  await shot(r2, "11-start-over");
  await r2.getByRole("button", { name: "Start over" }).last().click();
  await a.waitForTimeout(3000);
  await shot(a, "11-changed");
  await write(a, "This must wait");
  await shot(a, "11-stopped");
  await a.locator(".sealed-notice button").last().click(); await a.waitForTimeout(900);
  await a.locator(".message-failed button").first().click(); await a.waitForTimeout(1500);
  await shot(a, "11-accepted");
  console.log("the key is on the server:", (await world.everything()).includes(key));
  // A group, and then someone new in it.
  const meena = await person("meena");
  for (const one of [anna, ravi]) await world.connect(one, meena);
  const { body: group } = await world.call(anna, "POST", "/groups", { userId: anna.id, name: "Trip", memberIds: [ravi.id] });
  await a.reload(); await a.waitForTimeout(5000);
  await into(a, "Trip");
  await write(a, "Only the two of us");
  const { body: { code } } = await world.call(anna, "POST", "/folder-links", { userId: anna.id, name: "Trips", groupIds: [group.id] });
  await world.call(meena, "POST", `/folder-links/${code}/join`, { userId: meena.id });
  const m = await open(meena);
  await a.waitForTimeout(1500);
  await shot(a, "13-group-new");
  await into(m, "Trip");
  await shot(m, "13-group-newcomer");
  // Signing out without a recovery key warns first, and then leaves nothing.
  await r2.goto(site); await r2.waitForTimeout(4500);
  await r2.locator(".bottom-nav button").last().click(); await r2.waitForTimeout(700);
  await r2.getByRole("button", { name: "Settings" }).click(); await r2.waitForTimeout(900);
  await r2.getByText("Sign out", { exact: true }).last().click(); await r2.waitForTimeout(900);
  await shot(r2, "12-sign-out");
  console.log("on the server:", (await world.everything()).includes("only you can read"));
} catch (error) { console.log(error); } finally {
  console.log("problems", problems);
  await browser.close();
  await world.stop();
}
process.exit();
