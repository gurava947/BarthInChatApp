// One page of the app in a process of its own: the app's real services, worker and device store, with stand-ins for what only a
// browser has (IndexedDB from fake-indexeddb, a Worker in the same thread). tests/helpers/pages.mjs starts it and asks.
import "fake-indexeddb/auto";
import { cp } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const [, , site, bundle] = process.argv;
const saved = new Map();
const storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, String(value)), removeItem: (key) => void saved.delete(key), get length() { return saved.size; }, key: (at) => [...saved.keys()][at] ?? null };
// Object.keys(localStorage) is used by the app.
globalThis.localStorage = new Proxy(storage, { ownKeys: () => [...saved.keys()], getOwnPropertyDescriptor: (_, key) => saved.has(key) ? { configurable: true, enumerable: true, value: saved.get(key) } : undefined });
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const events = new EventTarget();
globalThis.window = globalThis;
globalThis.location = { origin: site, href: `${site}/`, protocol: "http:", hostname: "127.0.0.1", search: "", pathname: "/" };
for (const name of ["addEventListener", "removeEventListener", "dispatchEvent"]) globalThis[name] = events[name].bind(events);
globalThis.document = Object.assign(new EventTarget(), { hidden: false, visibilityState: "visible", documentElement: { dataset: {}, style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} } }, createElement: () => ({ style: {}, getContext: () => null }), hasFocus: () => true });
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.screen = { width: 390, height: 800 };
globalThis.requestAnimationFrame = (work) => setTimeout(work, 0);
// The encryption library looks for IndexedDB only in a window or a worker.
globalThis.WorkerGlobalScope = class {};
globalThis.ProgressEvent ??= class extends Event {};

// What this page asks the network for, as text; and a hook for a dishonest server.
const traffic = [];
const jar = new Map();
let tamper = null;
const plainFetch = globalThis.fetch;
globalThis.fetch = async (address, init = {}) => {
  const url = String(address?.url ?? address);
  const full = url.startsWith("/") ? site + url : url;
  if (full.startsWith("blob:") || full.startsWith("data:") || full.startsWith("file:")) return plainFetch(full, init);
  const body = init.body;
  traffic.push(`${init.method ?? "GET"} ${full} ${typeof body === "string" ? body : body instanceof Blob ? Buffer.from(await body.arrayBuffer()).toString("latin1") : ""}`);
  const { keepalive: _, ...rest } = init;
  // A browser hands its cookies back by itself; pictures are asked for with one.
  const headers = new Headers(rest.headers);
  if (jar.size) headers.set("cookie", [...jar].map(([name, value]) => `${name}=${value}`).join("; "));
  const answer = await plainFetch(full, { ...rest, headers });
  for (const cookie of answer.headers.getSetCookie()) { const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie); jar.set(name, value); }
  if (!tamper || !(answer.headers.get("content-type") ?? "").includes("json")) return answer;
  const value = await answer.json();
  return Response.json(tamper(full, value) ?? value, { status: answer.status });
};
globalThis.XMLHttpRequest = class {
  upload = {}; headers = {}; status = 0; responseText = "";
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(name, value) { this.headers[name] = value; }
  abort() { this.onabort?.(); }
  send(body) { fetch(this.url, { method: this.method, headers: this.headers, body }).then(async (answer) => { this.status = answer.status; this.responseText = await answer.text(); this.onload?.(); }, () => this.onerror?.()); }
};

// The worker runs in this thread; only one page of a browser at a time is played here.
let instance = 0;
const locks = { held: new Set(), async request(name, work) { while (this.held.has(name)) await new Promise((resolve) => setTimeout(resolve, 5)); this.held.add(name); try { return await work(); } finally { this.held.delete(name); } } };
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks, onLine: true, language: "en", userAgent: "test page", maxTouchPoints: 0 } });
const workers = new Set();
// A browser closes a page's stores with the page.
const stores = new Set();
const openStore = IDBFactory.prototype.open;
IDBFactory.prototype.open = function open(...input) { const asked = openStore.apply(this, input); asked.addEventListener("success", () => stores.add(asked.result)); return asked; };
globalThis.Worker = class {
  constructor() {
    workers.add(this);
    const scope = globalThis.self = Object.assign(Object.create(globalThis), { postMessage: (data, move) => queueMicrotask(() => this.live && this.onmessage?.({ data: structuredClone(data, { transfer: move ?? [] }) })), close: () => undefined });
    this.live = true;
    this.waiting = import(`${pathToFileURL(`${bundle}/worker.js`).href}?${++instance}`).then(() => scope);
  }
  postMessage(data) { const copy = structuredClone(data); void this.waiting.then((scope) => scope.onmessage({ data: copy })); }
  terminate() { this.live = false; locks.held.clear(); }
};

let app = await import(pathToFileURL(`${bundle}/app.js`).href);
const page = {
  get app() { return app; }, saved, traffic, state: {},
  tamper: (work) => { tamper = work; },
  /** The page is loaded again: everything in memory is gone, the device's stores stay. */
  async reload() {
    for (const worker of workers) worker.terminate();
    workers.clear();
    for (const store of stores) store.close();
    stores.clear();
    // A real reload also drops what the old page had timed, such as the 60 ms before it asks for the chats to be read again.
    // Here the old code stays in memory, so its short timers run out before anyone listens to the new page.
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Every file is loaded anew, also those that the app fetches on demand: a copy of the bundle has addresses of its own.
    const copy = `${bundle}-again-${process.pid}-${++instance}`;
    await cp(bundle, copy, { recursive: true });
    app = await import(pathToFileURL(`${copy}/app.js`).href);
  },
};
process.on("message", async ({ id, code, args }) => {
  try {
    const value = await (0, eval)(`(${code})`)(page, ...args);
    process.send({ id, value: value === undefined ? null : value });
  } catch (error) { process.send({ id, error: { message: error.message, code: error.code, stack: error.stack } }); }
});
process.on("unhandledRejection", (error) => console.error("unhandled", error));
process.send({ ready: true });
