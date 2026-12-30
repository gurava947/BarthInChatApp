// The passcode on this device. It guards the screen: whoever holds an open phone or computer still cannot see INChat.
import { useSyncExternalStore } from "react";
import { t } from "../i18n";

type Saved = {
  salt: string; hash: string; length: number;
  /** Minutes away before it locks by itself. 0: as soon as INChat is left. -1: only when INChat is closed. */
  minutes: number;
  /** The fingerprint or face this device offered, if it was added. */
  finger: string;
  /** Notifications say only that something arrived while INChat is locked. */
  quiet: boolean;
  wrong: number; waitUntil: number;
};
export type LockInfo = { on: boolean; locked: boolean; length: number; minutes: number; finger: boolean; quiet: boolean; waitUntil: number };

const key = "inchat-lock";
const triesBeforeWait = 5;
const root = document.documentElement;
const listeners = new Set<() => void>();

const read = (): Saved | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as Saved | null; } catch { return null; }
};
let saved = read();
let locked = Boolean(saved);
let info: LockInfo;
function tell() {
  info = { on: Boolean(saved), locked, length: saved?.length ?? 4, minutes: saved?.minutes ?? 1, finger: Boolean(saved?.finger), quiet: saved?.quiet ?? true, waitUntil: saved?.waitUntil ?? 0 };
  root.classList.toggle("is-locked", locked);
  // The service worker reads this before it shows a notification.
  if ("caches" in window) void caches.open("inchat-state").then((cache) => cache.put("/lock", new Response(JSON.stringify({ hide: Boolean(saved?.quiet), locked })))).catch(() => undefined);
  listeners.forEach((listener) => listener());
}
function save(next: Saved | null) {
  saved = next;
  if (next) localStorage.setItem(key, JSON.stringify(next)); else localStorage.removeItem(key);
  tell();
}
tell();
// Another tab turned it on, off or changed it.
window.addEventListener("storage", (event) => {
  if (event.key !== key) return;
  saved = read();
  if (!saved) locked = false;
  tell();
});

export const useLock = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => info);
export const isLocked = () => locked;
export function lockNow() { if (saved && !locked) { locked = true; tell(); } }
function unlock() {
  locked = false;
  if (saved) save({ ...saved, wrong: 0, waitUntil: 0 }); else tell();
}

const text = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes = (value: string) => Uint8Array.from(atob(value), (letter) => letter.charCodeAt(0));
export const newSalt = () => text(crypto.getRandomValues(new Uint8Array(16)));
/** Only this is kept of a passcode, a number or a password. */
export async function hashOf(code: string, salt: string) {
  const start = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  return text(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes(salt), iterations: 250_000 }, start, 256));
}

/** Turns the passcode on, or changes it. */
export async function setPasscode(code: string) {
  const salt = newSalt();
  save({ minutes: 1, finger: "", quiet: true, ...saved, salt, hash: await hashOf(code, salt), length: code.length, wrong: 0, waitUntil: 0 });
}
export function removePasscode() { locked = false; save(null); }
export const setLockMinutes = (minutes: number) => { if (saved) save({ ...saved, minutes }); };
export const setLockQuiet = (quiet: boolean) => { if (saved) save({ ...saved, quiet }); };
export const removeFinger = () => { if (saved) save({ ...saved, finger: "" }); };

/** Until when the next try waits, after this many wrong ones. */
export const waitAfter = (wrong: number) => wrong >= triesBeforeWait ? Date.now() + Math.min(3600, 30 * 2 ** (wrong - triesBeforeWait)) * 1000 : 0;
export const leftOf = (wrong: number) => Math.max(0, triesBeforeWait - wrong);
/** Tries a passcode. After five wrong ones each next try has to wait, longer every time. */
export async function tryPasscode(code: string, opens = true): Promise<boolean> {
  if (!saved || saved.waitUntil > Date.now()) return false;
  if (await hashOf(code, saved.salt) === saved.hash) {
    if (opens) unlock(); else save({ ...saved, wrong: 0, waitUntil: 0 });
    return true;
  }
  const wrong = saved.wrong + 1;
  save({ ...saved, wrong, waitUntil: waitAfter(wrong) });
  return false;
}
export const triesLeft = () => leftOf(saved?.wrong ?? 0);

// ---------- Fingerprint or face ----------
/** Whether this device has a fingerprint or face reader that web pages may ask. */
export const fingerReady = async () => Boolean(window.PublicKeyCredential) && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

/** The device's own question may cover INChat for a moment; that is not leaving it. */
async function whileAsked<T>(question: Promise<T>): Promise<T> {
  pickingUntil = Date.now() + 65_000;
  try { return await question; } finally { pickingUntil = 0; }
}
/** Asks the device to remember a fingerprint or face for INChat; what comes back names it. */
export async function makeFinger(name: string) {
  const made = await whileAsked(navigator.credentials.create({ publicKey: {
    challenge: random(32), rp: { name: "INChat" }, user: { id: random(16), name, displayName: name },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" }, timeout: 60_000, attestation: "none",
  } }));
  if (!made) throw new Error(t("The fingerprint could not be added."));
  return text((made as PublicKeyCredential).rawId);
}
/** Asks for the finger or face that was added. */
export const askFinger = async (id: string) => Boolean(await whileAsked(navigator.credentials.get({ publicKey: { challenge: random(32), allowCredentials: [{ type: "public-key", id: bytes(id), transports: ["internal"] }], userVerification: "required", timeout: 60_000 } })).catch(() => null));
export async function addFinger(name: string) {
  const finger = await makeFinger(name);
  if (saved) save({ ...saved, finger });
}
/** Opens INChat with the fingerprint or face. */
export async function tryFinger() {
  if (!saved?.finger) return false;
  const found = await askFinger(saved.finger);
  if (found) unlock();
  return found;
}

// ---------- Locking by itself ----------
let leftAt = 0;
let usedAt = Date.now();
let pickingUntil = 0;
/** Something that keeps the screen busy without touching it, such as a call. */
let busy = () => false;
export const keepOpenWhile = (check: () => boolean) => { busy = check; };

// Choosing a photo leaves the page for a moment; that is not leaving INChat.
document.addEventListener("click", (event) => {
  if (event.target instanceof HTMLInputElement && event.target.type === "file") pickingUntil = Date.now() + 5 * 60_000;
}, true);
/** Why INChat is left without being left: a photo is being chosen, or a call goes on. */
export const staysOpen = () => pickingUntil > Date.now() ? "picking" : busy() ? "busy" : "";
document.addEventListener("visibilitychange", () => {
  if (!saved) { if (!document.hidden) pickingUntil = 0; return; }
  if (document.hidden) {
    leftAt = Date.now();
    if (saved.minutes === 0 && pickingUntil < leftAt && !busy()) lockNow();
    return;
  }
  const away = Date.now() - leftAt;
  if (saved.minutes >= 0 && leftAt && away >= saved.minutes * 60_000 && pickingUntil < Date.now() && !busy()) lockNow();
  pickingUntil = 0;
  usedAt = Date.now();
});
for (const name of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(name, () => { usedAt = Date.now(); }, { passive: true, capture: true });
window.setInterval(() => {
  if (saved && saved.minutes > 0 && !document.hidden && !busy() && Date.now() - usedAt >= saved.minutes * 60_000) lockNow();
}, 10_000);
