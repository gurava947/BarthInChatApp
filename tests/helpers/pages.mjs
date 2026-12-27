// Whole devices for the encryption tests: the app's own code, signed in to a real server by the key of a linked device.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { startWorld } from "./e2ee.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const host = fileURLToPath(new URL("./page-host.mjs", import.meta.url));

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The newest message of a chat as this page shows it. */
export const last = async (page, chatId) => (await page.chat(chatId)).messages.at(-1);
export const until = async (work, what = "it") => { for (let tries = 0; tries < 60; tries += 1) { const value = await work(); if (value) return value; await wait(60); } throw new Error(`Waited too long for ${what}.`); };
/** Both devices show the same pictures, and the person says yes on both. */
export async function approve(fresh, old) {
  // Coming online makes a page ask for news, also where the test has no live updates (Postgres).
  const state = (page) => page.do(({ app }) => { window.dispatchEvent(new Event("online")); return app.sealingNow().now().status; });
  await fresh.do(({ app }) => app.sealingNow().askApproval());
  const asked = await until(async () => (await state(old)).approvals[0], "the question on the old device");
  await old.do(({ app }, id) => app.sealingNow().acceptApproval(id), asked.id);
  const [one, two] = await until(async () => { const both = [(await state(fresh)).approvals[0], (await state(old)).approvals[0]]; return both.every((item) => item?.phase === "compare") && both; }, "the pictures");
  assert.deepEqual(one.emoji, two.emoji);
  await fresh.do(({ app }, id) => app.sealingNow().confirmApproval(id), one.id);
  await old.do(({ app }, id) => app.sealingNow().confirmApproval(id), two.id);
  await until(async () => (await state(fresh)).state === "ready", "the approval");
}

export async function startPages(options) {
  const world = await startWorld(options);
  // Inside the project, so that the bundle finds the project's packages.
  const bundle = await mkdtemp(join(root, "node_modules/.pages-"));
  await build({ root, configFile: false, logLevel: "error", publicDir: false, define: { "import.meta.env.VITE_CHAT_BACKEND": '"sqlite"', "import.meta.env.VITE_SUPABASE_URL": '"http://127.0.0.1:1"', "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '"none"' },
    build: { ssr: true, outDir: bundle, emptyOutDir: false, minify: false, rollupOptions: { input: { app: join(root, "tests/helpers/app-entry.ts"), worker: join(root, "src/e2ee/worker.ts") }, output: { entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js" } } } });
  const site = world.base.replace(/\/api$/, "");
  const pages = [];
  /** A new browser of this person, signed in. `do(work, ...args)` runs `work` inside it. */
  const open = async (who) => {
    const child = fork(host, [site, bundle], { stdio: ["ignore", "pipe", "pipe", "ipc"], execArgv: ["--no-warnings"] });
    const asked = new Map();
    let last = 0;
    const page = { who, log: "", do: (work, ...args) => new Promise((resolve, reject) => { const id = ++last; asked.set(id, { resolve, reject }); child.send({ id, code: String(work), args }); }), close: () => child.kill() };
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (part) => { page.log += part; });
    await new Promise((resolve, reject) => {
      child.on("message", ({ ready, id, value, error }) => {
        if (ready) return resolve();
        const one = asked.get(id);
        asked.delete(id);
        if (error) one.reject(Object.assign(new Error(error.message), { code: error.code, inside: error.stack })); else one.resolve(value);
      });
      child.on("exit", () => { reject(new Error(page.log)); for (const one of asked.values()) one.reject(new Error(`The page ended.\n${page.log}`)); });
    });
    pages.push(page);
    page.signIn = async () => {
      const secret = randomBytes(32).toString("base64url");
      const started = await world.call(who, "POST", "/link", { proof: createHash("sha256").update(secret).digest("hex") });
      const approved = await world.call(who, "POST", `/link/${started.body.id}/approve`, { number: started.body.number });
      const { body } = await world.call(who, "POST", `/link/${started.body.id}/claim`, { secret });
      if (!body.token) throw new Error(`No key for the page: ${JSON.stringify([started, approved, body])}`);
      page.deviceId = await page.do(async ({ app, state }, key, name, email) => {
        app.setLinkedKey(key);
        const { user } = await app.api.login(name, email);
        state.me = user.id;
        return localStorage.getItem("inchat-device");
      }, body.token, who.name, who.email);
      await page.read();
    };
    /** Reads the account's data as the app does and waits until the keys have settled. */
    page.read = () => page.do(async ({ app, state }) => {
      state.data = await app.api.bootstrap(state.me);
      app.outbox.openOutbox(state.me, async () => undefined);
      for (let tries = 0; app.sealingNow() && app.sealingNow().now().status.state === "starting"; tries += 1) {
        if (tries > 400) throw new Error("The keys did not settle.");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return app.sealingNow()?.now().status.state ?? "none";
    });
    /** The messages of one chat as the app would show them, once nothing is waiting any more. */
    page.chat = (chatId, tries = 40) => page.do(async ({ app, state }, id, most) => {
      let chat;
      for (let turn = 0; turn < most; turn += 1) {
        state.data = await app.api.bootstrap(state.me);
        chat = state.data.chats.find((one) => one.id === id);
        if (chat && !chat.messages.some((message) => message.problem === "waiting")) break;
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      return chat;
    }, chatId, tries);
    page.send = (chatId, body, kind = "text", payload, extra) => page.do(({ app, state }, ...args) => app.api.sendMessage(state.me, ...args), chatId, body, kind, payload ?? undefined, extra ?? {});
    await page.signIn();
    return page;
  };
  const person = async (name) => { const email = `${name}@test.app`; const { body } = await world.call({ email }, "POST", "/login", { name, email }); return { name, email, id: body.user.id }; };
  const stop = async () => { for (const page of pages) page.close(); await world.stop(); for (const name of await readdir(dirname(bundle))) if (name.startsWith(basename(bundle))) await rm(join(dirname(bundle), name), { recursive: true, force: true }); };
  return { world, open, person, stop };
}
