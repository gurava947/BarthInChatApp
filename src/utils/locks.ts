// Locks on single chats and on pages, on this device. One number, password or fingerprint opens them; each opens alone and
// shuts again when INChat is left. The words of a locked chat stand nowhere outside it: not in the list of chats, not in the
// search, not in a notification.
import { useSyncExternalStore } from "react";
import { askFinger, hashOf, leftOf, makeFinger, newSalt, staysOpen, waitAfter } from "./lock";

export const lockedPages = ["Home", "Reels", "Chats", "Explore", "Profile", "Settings"] as const;
export type LockedPage = typeof lockedPages[number];
export type CodeKind = "pin" | "password";
type Saved = { kind: CodeKind; salt: string; hash: string; length: number; /** The fingerprint or face, if it was added. */ finger: string; items: string[]; wrong: number; waitUntil: number };
export type LocksInfo = { on: boolean; kind: CodeKind; length: number; finger: boolean; items: ReadonlySet<string>; open: ReadonlySet<string>; waitUntil: number; left: number };

export const chatKey = (chatId: string) => `chat:${chatId}`;
export const pageKey = (page: LockedPage) => `page:${page}`;
export const isLockedPage = (page: string): page is LockedPage => (lockedPages as readonly string[]).includes(page);

const key = "inchat-locks";
const listeners = new Set<() => void>();
const read = (): Record<string, Saved> => { try { return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, Saved>; } catch { return {}; } };
let all = read();
let person = "";
let open: ReadonlySet<string> = new Set();
let info: LocksInfo;
function tell() {
  const mine = all[person];
  info = { on: Boolean(mine), kind: mine?.kind ?? "pin", length: mine?.length ?? 4, finger: Boolean(mine?.finger), items: new Set(mine?.items), open, waitUntil: mine?.waitUntil ?? 0, left: leftOf(mine?.wrong ?? 0) };
}
function changed() {
  tell();
  listeners.forEach((listener) => listener());
}
/** The service worker reads this before it shows a notification: only which chats keep quiet. */
function tellWorker() {
  if (!("caches" in window)) return;
  const quiet = Object.fromEntries(Object.entries(all).filter(([, { items }]) => items.some((item) => item.startsWith("chat:") || item === pageKey("Chats")))
    .map(([id, { items }]) => [id, { chats: items.filter((item) => item.startsWith("chat:")).map((item) => item.slice(5)), all: items.includes(pageKey("Chats")) }]));
  void caches.open("inchat-state").then((cache) => cache.put("/locks", new Response(JSON.stringify(quiet)))).catch(() => undefined);
}
function save(next: Saved | null) {
  const { [person]: _mine, ...others } = all;
  all = next ? { ...others, [person]: next } : others;
  if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all)); else localStorage.removeItem(key);
  tellWorker();
  changed();
}
tell();
tellWorker();
// Another tab changed them.
window.addEventListener("storage", (event) => { if (event.key === key) { all = read(); changed(); } });

/** Whose locks these are. Called before anything of the account is drawn. */
export function locksFor(userId: string) {
  if (person === userId) return;
  person = userId;
  open = new Set();
  tell();
}
export const locksNow = () => info;
export const useLocks = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, locksNow);

export const isShut = (item: string) => info.items.has(item) && !info.open.has(item);
/** Whether the words of this chat may stand nowhere outside it, also while it is open. */
export const hides = (chatId: string) => info.items.has(chatKey(chatId)) || info.items.has(pageKey("Chats"));
export function openItem(item: string) { open = new Set([...open, item]); changed(); }
export function shutAll() { if (open.size) { open = new Set(); changed(); } }
export function lockItem(item: string) { const mine = all[person]; if (mine && !mine.items.includes(item)) save({ ...mine, items: [...mine.items, item] }); }
export function unlockItem(item: string) { const mine = all[person]; if (mine) save({ ...mine, items: mine.items.filter((one) => one !== item) }); }

/** Sets the number or password, or changes it. */
export async function setCode(kind: CodeKind, code: string) {
  const salt = newSalt();
  const hash = await hashOf(code, salt);
  const { finger = "", items = [] } = all[person] ?? {};
  save({ finger, items, kind, salt, hash, length: code.length, wrong: 0, waitUntil: 0 });
}
/** After five wrong tries each next one has to wait, longer every time. */
export async function tryCode(code: string): Promise<boolean> {
  const mine = all[person];
  if (!mine || mine.waitUntil > Date.now()) return false;
  const right = await hashOf(code, mine.salt) === mine.hash;
  const wrong = right ? 0 : mine.wrong + 1;
  if (right ? mine.wrong || mine.waitUntil : true) save({ ...all[person] ?? mine, wrong, waitUntil: waitAfter(wrong) });
  return right;
}
export async function addLockFinger(name: string) { const finger = await makeFinger(name); const mine = all[person]; if (mine) save({ ...mine, finger }); }
export function removeLockFinger() { const mine = all[person]; if (mine) save({ ...mine, finger: "" }); }
export const tryLockFinger = async () => { const mine = all[person]; return Boolean(mine?.finger) && askFinger(mine.finger); };
/** Every lock of this person is gone from this device: turned off, or signed out. */
export function dropLocks(userId = person) {
  if (userId === person) { open = new Set(); save(null); return; }
  const { [userId]: _theirs, ...others } = all;
  all = others;
  if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all)); else localStorage.removeItem(key);
  tellWorker();
}

// ---------- Leaving INChat ----------
let after: "" | "busy" | "sound" = "";
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    after = "";
    if (!open.size) return;
    const why = staysOpen();
    // A voice message plays on, as everywhere: its chat shuts when INChat is looked at again, and is covered until then.
    const sound = [...document.querySelectorAll<HTMLAudioElement>("audio[data-title]")].some((audio) => !audio.paused);
    if (why === "picking") return;
    if (why === "busy") { after = "busy"; return; }
    if (sound) { after = "sound"; document.documentElement.classList.toggle("is-veiled", true); return; }
    shutAll();
    return;
  }
  if (after === "sound" || (after === "busy" && !staysOpen())) shutAll();
  after = "";
  document.documentElement.classList.toggle("is-veiled", false);
});
