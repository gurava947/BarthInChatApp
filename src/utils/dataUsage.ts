// How much data INChat has used on this device, by kind of network and kind of data. Kept on this device only.
import { getPrefs } from "./prefs";
import { useSyncExternalStore } from "react";

export const networks = [["all", "All"], ["mobile", "Mobile"], ["wifi", "Wi-Fi"], ["roaming", "Roaming"]] as const;
export type Network = "mobile" | "wifi" | "roaming";
export const categories = [
  ["photos", "Photos", "#3a86c8"],
  ["videos", "Videos", "#8b6ce0"],
  ["voice", "Voice messages", "#2f9c86"],
  ["files", "Documents", "#e0793c"],
  ["messages", "Messages and lists", "#d4588a"],
  ["app", "App files", "#5a6b86"],
] as const;
export type Category = typeof categories[number][0];
export type Count = { sent: number; received: number };
export type Totals = Record<Network, Record<Category, Count>>;

const storageKey = "inchat-data-usage";
const empty = (): Totals => Object.fromEntries((["mobile", "wifi", "roaming"] as const).map((network) => [network, Object.fromEntries(categories.map(([key]) => [key, { sent: 0, received: 0 }]))])) as Totals;

function load(): Totals {
  const base = empty();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<Record<Network, Partial<Record<Category, Partial<Count>>>>>;
    for (const network of Object.keys(base) as Network[]) for (const [key] of categories) {
      const found = saved[network]?.[key];
      if (found) base[network][key] = { sent: Math.max(0, Number(found.sent) || 0), received: Math.max(0, Number(found.received) || 0) };
    }
  } catch { /* start from nothing */ }
  return base;
}

const sinceKey = "inchat-data-usage-since";
const networkKeys = ["mobile", "wifi", "roaming"] as const;
let totals = load();
/** What this page counted since it last saved. Another tab may have saved meanwhile, so a save adds to what is stored. */
let pending = empty();
/** The day the counting began, or began again after a reset. */
let since = Number(localStorage.getItem(sinceKey)) || Date.now();
const listeners = new Set<() => void>();
let flushing = 0;
function flush() {
  window.clearTimeout(flushing);
  flushing = 0;
  try {
    const stored = load();
    for (const network of networkKeys) for (const [key] of categories) {
      stored[network][key].sent += pending[network][key].sent;
      stored[network][key].received += pending[network][key].received;
    }
    since = Number(localStorage.getItem(sinceKey)) || since;
    localStorage.setItem(storageKey, JSON.stringify(stored));
    localStorage.setItem(sinceKey, String(since));
    totals = stored;
    pending = empty();
    listeners.forEach((listener) => listener());
  } catch { /* the page keeps counting without saving */ }
}
function changed() {
  totals = { ...totals };
  listeners.forEach((listener) => listener());
  if (!flushing) flushing = window.setTimeout(flush, 1500);
}

/** The kind of network now. A browser cannot tell roaming, so the person says so (Data usage › I am roaming). */
export function networkNow(): Network {
  if (getPrefs().roaming) return "roaming";
  const connection = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return connection?.type === "cellular" ? "mobile" : "wifi";
}

/** True when the browser says which kind of network it is on (Android Chrome does; most others do not). */
export const networkKnown = () => Boolean((navigator as Navigator & { connection?: { type?: string } }).connection?.type);

export function addUsage(category: Category, direction: keyof Count, bytes: number, network = networkNow()) {
  if (!(bytes > 0)) return;
  totals[network][category][direction] += Math.round(bytes);
  pending[network][category][direction] += Math.round(bytes);
  changed();
}

export function resetDataUsage() {
  totals = empty();
  pending = empty();
  since = Date.now();
  try { localStorage.setItem(storageKey, JSON.stringify(totals)); localStorage.setItem(sinceKey, String(since)); } catch { /* nothing to save to */ }
  listeners.forEach((listener) => listener());
}

export const readDataUsage = () => totals;
export const usageSince = () => since;
export function useDataUsage() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => totals);
}

/** Sums one network, or all of them. */
export function sumUsage(source: Totals, network: Network | "all") {
  const sum = Object.fromEntries(categories.map(([key]) => [key, { sent: 0, received: 0 }])) as Record<Category, Count>;
  for (const name of network === "all" ? (["mobile", "wifi", "roaming"] as const) : [network]) for (const [key] of categories) {
    sum[key].sent += source[name][key].sent;
    sum[key].received += source[name][key].received;
  }
  return sum;
}

/** Which kind of data a request or a download is, from its address and what asked for it. */
export function categoryOf(url: string, initiator = ""): Category {
  const path = (() => { try { return new URL(url, location.origin).pathname; } catch { return url; } })();
  if (/^\/api\/media(\/|$)/.test(path)) {
    return initiator === "img" ? "photos" : initiator === "video" ? "videos" : initiator === "audio" ? "voice" : "files";
  }
  return path.startsWith("/api/") ? "messages" : "app";
}

/** The kind of data an upload is, from the type the file was sent as. */
export const categoryOfUpload = (url: string, type: string): Category =>
  /^\/api\/media(\?|$)/.test((() => { try { const link = new URL(url, location.origin); return link.pathname + link.search; } catch { return url; } })())
    ? type.startsWith("image/") ? "photos" : type.startsWith("video/") ? "videos" : type.startsWith("audio/") ? "voice" : "files"
    : "messages";

const sizeOf = (body: unknown): number => {
  if (!body) return 0;
  if (typeof body === "string") return new TextEncoder().encode(body).length;
  if (body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString()).length;
  if (body instanceof FormData) { let sum = 0; body.forEach((value, name) => { sum += name.length + (typeof value === "string" ? value.length : value.size); }); return sum; }
  return 0;
};

let watching = false;
/** Starts counting: what comes in (the browser's own timings of every download) and what goes out (every request body). Once. */
export function watchDataUsage() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  // The service worker fetches photos and voice messages itself, so the page cannot time them: it tells the page what it fetched.
  // Whichever of the two reports a file first counts it; the other is skipped for 10 seconds.
  const told = new Map<string, number>();
  const timed = new Map<string, number>();
  const fresh = (map: Map<string, number>, path: string) => Date.now() - (map.get(path) ?? 0) < 10_000;
  const remember = (map: Map<string, number>, path: string) => { if (map.size > 300) map.clear(); map.set(path, Date.now()); };
  try {
    const seen = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        // transferSize is 0 when the answer came from the browser's own copy: nothing was used.
        if (!(entry.transferSize > 0)) continue;
        const path = new URL(entry.name, location.origin).pathname;
        if (entry.workerStart > 0 && path.startsWith("/api/media/")) {
          if (fresh(told, path)) continue;
          remember(timed, path);
        }
        addUsage(categoryOf(entry.name, entry.initiatorType), "received", entry.transferSize);
      }
    });
    seen.observe({ type: "resource", buffered: true });
  } catch { /* an older browser: only what goes out is counted */ }
  navigator.serviceWorker?.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: string; url?: string; initiator?: string; bytes?: number } | null;
    if (data?.type !== "data-used" || typeof data.url !== "string" || !(Number(data.bytes) > 0) || fresh(timed, data.url)) return;
    remember(told, data.url);
    addUsage(categoryOf(data.url, data.initiator ?? ""), "received", Number(data.bytes));
  });

  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const bytes = sizeOf(init?.body);
      if (bytes > 0) {
        const type = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("content-type") ?? "";
        addUsage(categoryOfUpload(url, type), "sent", bytes + url.length);
      } else addUsage("messages", "sent", url.length + 300);
    } catch { /* counting never stops a request */ }
    return realFetch(input, init);
  };

  const open = XMLHttpRequest.prototype.open;
  const setHeader = XMLHttpRequest.prototype.setRequestHeader;
  const send = XMLHttpRequest.prototype.send;
  type Counted = XMLHttpRequest & { __url?: string; __type?: string };
  XMLHttpRequest.prototype.open = function (this: Counted, method: string, url: string | URL, ...rest: unknown[]) { this.__url = String(url); return (open as (...args: unknown[]) => void).call(this, method, url, ...rest); } as typeof open;
  XMLHttpRequest.prototype.setRequestHeader = function (this: Counted, name: string, value: string) { if (name.toLowerCase() === "content-type") this.__type = value; return setHeader.call(this, name, value); };
  XMLHttpRequest.prototype.send = function (this: Counted, body?: Document | XMLHttpRequestBodyInit | null) {
    try {
      const bytes = sizeOf(body);
      if (bytes > 0) addUsage(categoryOfUpload(this.__url ?? "", this.__type ?? (body instanceof Blob ? body.type : "")), "sent", bytes);
    } catch { /* counting never stops a request */ }
    return send.call(this, body);
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}
