// The live line keeps itself up: nobody is told that it broke, and it is there again on its own. The library that the app
// uses (Supabase Realtime) runs here for real, against a small server that speaks its language and can be made to fail.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { RealtimeClient } from "@supabase/realtime-js";
import { WebSocket, WebSocketServer } from "ws";
import { openLine } from "../src/services/line.ts";
import { keepTrying } from "../src/utils/keepTrying.ts";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ready, what) => { for (let tries = 0; tries < 400; tries += 1) { if (ready()) return; await wait(20); } throw new Error(`Waited too long for ${what}.`); };

let server, sockets, joins, deaf;
before(async () => {
  server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((resolve) => server.on("listening", resolve));
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("message", (raw) => {
      if (deaf.has(socket)) return;
      const said = JSON.parse(raw);
      const [join, ref, topic, event] = said;
      if (event === "phx_join") joins.push(topic);
      socket.send(JSON.stringify([join, ref, topic, "phx_reply", { status: "ok", response: {} }]));
    });
  });
});
after(() => { for (const socket of server.clients) socket.terminate(); server.close(); });
beforeEach(() => { sockets = new Set(); joins = []; deaf = new Set(); });

/** A page with a line of its own. `asks` answers what the page asks the INChat server; it may throw. */
function page(asks = {}) {
  const realtime = new RealtimeClient(`ws://127.0.0.1:${server.address().port}/realtime/v1`, { params: { apikey: "none" }, transport: WebSocket, reconnectAfterMs: () => 30_000, heartbeatIntervalMs: 1000, timeout: 1500 });
  const heard = [];
  let over = false;
  const line = openLine({
    client: { channel: (topic, options) => realtime.channel(topic, options), removeChannel: (channel) => realtime.removeChannel(channel), realtime },
    ask: async (path, body) => { heard.push(`ask ${path}`); return asks[path] ? asks[path](body) : path === "topic" ? { topic: "one" } : {}; },
    fire: (event, data) => heard.push(data === undefined ? event : `${event} ${JSON.stringify(data)}`),
    over: () => over, busy: () => false, pauses: [40, 80],
  });
  return { line, heard, realtime, connects: () => heard.filter((what) => what === "connect").length, end: async () => { over = true; line.close(); await realtime.disconnect(); } };
}

test("keepTrying: longer and longer pauses, one at a time, and at once when there is a reason to", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };
  let tries = 0, works = false;
  const trying = keepTrying(async () => { tries += 1; if (!works) throw new Error("no"); }, [1000, 2000, 4000]);
  trying.now(); await settle();
  assert.equal(tries, 1);
  for (const [pause, count] of [[1000, 2], [2000, 3], [4000, 4], [4000, 5]]) {
    context.mock.timers.tick(pause - 1); await settle(); assert.equal(tries, count - 1);
    context.mock.timers.tick(1); await settle(); assert.equal(tries, count);
  }
  trying.hurry(); await settle(); assert.equal(tries, 6, "the connection is back: no waiting");
  works = true; trying.hurry(); await settle(); assert.equal(tries, 7);
  trying.hurry(); context.mock.timers.tick(60_000); await settle(); assert.equal(tries, 7, "it worked: nothing more to do");
  works = false; trying.later(); await settle(); assert.equal(tries, 7);
  context.mock.timers.tick(1000); await settle(); assert.equal(tries, 8, "and the pauses start small again");
  trying.stop(); context.mock.timers.tick(60_000); await settle(); assert.equal(tries, 8);
});

test("the first try fails: it goes on by itself, and is there in the end", async () => {
  let refused = 0;
  const one = page({ topic: () => { if (refused < 3) { refused += 1; throw new Error("503"); } return { topic: "one" }; } });
  await until(() => one.line.connected, "the line");
  assert.equal(refused, 3);
  assert.equal(one.connects(), 1);
  await one.end();
});

test("reporting in fails: the line does not say it is there, and reports again", async () => {
  let refused = 0;
  const one = page({ presence: () => { if (refused < 2) { refused += 1; throw new Error("500"); } return {}; } });
  await until(() => refused === 1, "the first report");
  assert.equal(one.line.connected, false);
  await until(() => one.line.connected, "the line");
  assert.equal(one.connects(), 1);
  await one.end();
});

test("the line breaks while the phone sleeps: looking at the app again brings it back at once", async () => {
  const one = page();
  await until(() => one.line.connected, "the line");
  for (const socket of sockets) socket.terminate();
  await until(() => !one.line.connected, "the break");
  const before = Date.now();
  one.line.look(5_000);
  await until(() => one.line.connected, "the way back");
  assert.ok(Date.now() - before < 4_000, "the library alone would have waited half a minute");
  assert.equal(one.connects(), 2, "the app hears of it, and reads what it missed");
  await one.end();
});

test("a line that only looks alive after a long sleep is made anew; a short look away changes nothing", async () => {
  const one = page();
  await until(() => one.line.connected, "the line");
  one.line.look(2_000);
  await wait(150);
  assert.deepEqual([one.connects(), joins.length], [1, 1]);
  for (const socket of sockets) deaf.add(socket);
  one.line.look(10 * 60_000);
  await until(() => one.connects() === 2 && one.line.connected, "a new line");
  assert.equal(joins.length, 2);
  await one.end();
});

test("the address of the updates changes: the page moves there", async () => {
  let address = "one";
  const one = page({ topic: () => ({ topic: address }) });
  await until(() => one.line.connected, "the line");
  address = "two";
  const [socket] = sockets;
  const news = { type: "broadcast", event: "inchat", payload: { event: "topic:changed" } };
  socket.send(JSON.stringify([null, null, "realtime:one", "broadcast", news]));
  await until(() => joins.includes("realtime:two") && one.line.connected, "the new address");
  await one.end();
});

test("the server closes the channel for good: a new one is opened", async () => {
  const one = page();
  await until(() => one.line.connected, "the line");
  const [socket] = sockets;
  const joined = one.realtime.getChannels()[0].channelAdapter?.getChannel?.().joinRef?.() ?? null;
  socket.send(JSON.stringify([joined, null, "realtime:one", "phx_close", {}]));
  await until(() => !one.line.connected, "the end of the channel");
  await until(() => one.line.connected, "the new channel");
  assert.equal(joins.length, 2);
  await one.end();
});
