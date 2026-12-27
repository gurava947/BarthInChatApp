// The last answer of the server for each account, kept on this device so that INChat opens with the chats at once and then
// updates them. It is kept as the server gave it: the words of encrypted chats are not in it, only what the keys can open.
import type { BootstrapPart } from "./api";
import type { Chat } from "../types";

/** Not "inchat-kept": the service worker removes that one, which 1.22.0 left behind. */
const cacheName = "inchat-chats";
const longest = 14 * 86_400_000;
/** Enough of each chat to fill the screen; older messages come from the server as before. */
const lastMessages = 60;
const place = (userId: string) => `/kept/${encodeURIComponent(userId)}`;

/** What of a chat may stay on this device: nothing of one whose messages disappear by themselves. */
const keepable = (chat: Chat): Chat => chat.disappearSeconds
  ? { ...chat, messages: [], preview: "", hasMoreMessages: true }
  : chat.messages.length > lastMessages ? { ...chat, messages: chat.messages.slice(-lastMessages), hasMoreMessages: true } : chat;

/** Puts a newer part of the data on top of what is kept. A short answer brings only the last messages of a chat. */
export function addPart(before: BootstrapPart | null, part: BootstrapPart, short: boolean): BootstrapPart {
  const next = { ...before, ...part };
  if (part.chats) {
    const known = new Map((before?.chats ?? []).map((chat) => [chat.id, chat]));
    next.chats = part.chats.map((chat) => {
      const older = short ? known.get(chat.id)?.messages.filter(({ id }) => !chat.messages.length || id < chat.messages[0].id) ?? [] : [];
      return keepable(older.length ? { ...chat, messages: [...older, ...chat.messages] } : chat);
    });
  }
  return next;
}

/** What is still true of a kept answer after some time: ended stories, notes and live places are left out. */
export function stillTrue(data: BootstrapPart, now = Date.now()): BootstrapPart {
  const lasts = <T extends { expiresAt: string }>(list?: T[]) => list?.filter((one) => Date.parse(one.expiresAt) > now);
  return { ...data, ...(data.updates && { updates: lasts(data.updates) }), ...(data.notes && { notes: lasts(data.notes) }), ...(data.locationShares && { locationShares: [] }) };
}

let mine = "";
/** The account that is open here. An answer that arrives after signing out is not kept. */
let open = "";
let now: BootstrapPart | null = null;
let timer = 0;
const write = () => {
  window.clearTimeout(timer);
  timer = 0;
  if (!now || !mine) return;
  const [userId, body] = [mine, JSON.stringify(now)];
  void caches.open(cacheName).then((cache) => mine === userId ? cache.put(place(userId), new Response(body, { headers: { "x-inchat-saved": String(Date.now()) } })) : undefined).catch(() => undefined);
};

// Turning all chats into text takes a while, so it is done seldom, and when the person leaves the page.
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && timer) write(); });

/** Keeps an answer of the server. It is written later, at a free moment or when the page is left. */
export function keepAnswer(userId: string, part: BootstrapPart, whole: boolean, short: boolean) {
  if (!("caches" in window) || open !== userId) return;
  if (mine !== userId) { mine = userId; now = null; }
  if (!now && !whole) return;
  now = addPart(whole ? null : now, part, short);
  if (!timer) timer = window.setTimeout(() => "requestIdleCallback" in window ? window.requestIdleCallback(write, { timeout: 2000 }) : write(), 20_000);
}

/** The answer kept from the last time, or null. */
export async function keptAnswer(userId: string): Promise<BootstrapPart | null> {
  open = userId;
  if (!("caches" in window)) return null;
  try {
    const answer = await (await caches.open(cacheName)).match(place(userId));
    if (!answer || Date.now() - Number(answer.headers.get("x-inchat-saved")) > longest) return null;
    return stillTrue(await answer.json() as BootstrapPart);
  } catch { return null; }
}

/** Nothing of the chats stays after signing out. */
export function forgetKept() {
  window.clearTimeout(timer);
  timer = 0;
  mine = open = "";
  now = null;
  return "caches" in window ? caches.delete(cacheName).then(() => undefined, () => undefined) : Promise.resolve();
}
