// More than one account on one device. Only one is signed in on the page at a time; the others wait with their
// own sign-in kept on this device, and switching swaps them and reloads the page so nothing of one stays for the other.
import { useSyncExternalStore } from "react";
import { t } from "../i18n";

export const maxAccounts = 3;
const listKey = "inchat-accounts";
const linkedName = "inchat-linked-key";
const deviceName = "inchat-device";
const userKey = "inchat-local-user";
const sessionPattern = /^sb-.+-auth-token(-code-verifier)?$/;

export type SavedAccount = { id: string; name: string; username: string; avatarUrl: string; email: string;
  /** The waiting sign-in: Supabase's own saved session, or the key of a device let in by QR code. */
  keep?: { session: Record<string, string>; linked: string; device: string } };

const listeners = new Set<() => void>();
function read(): SavedAccount[] {
  try {
    const list = JSON.parse(localStorage.getItem(listKey) ?? "[]") as SavedAccount[];
    return Array.isArray(list) ? list.filter((item) => typeof item?.id === "string").slice(0, maxAccounts) : [];
  } catch {
    return [];
  }
}
let accounts = read();
function write(next: SavedAccount[]) {
  accounts = next.slice(0, maxAccounts);
  if (accounts.length) localStorage.setItem(listKey, JSON.stringify(accounts));
  else localStorage.removeItem(listKey);
  listeners.forEach((listener) => listener());
}

/** What signs the current account in on this device, taken out of the way. */
function takeActive(remove: boolean) {
  const session: Record<string, string> = {};
  for (const key of Object.keys(localStorage)) {
    if (!sessionPattern.test(key)) continue;
    session[key] = localStorage.getItem(key) ?? "";
    if (remove) localStorage.removeItem(key);
  }
  const keep = { session, linked: localStorage.getItem(linkedName) ?? "", device: localStorage.getItem(deviceName) ?? "" };
  if (remove) {
    localStorage.removeItem(linkedName);
    localStorage.removeItem(deviceName);
    localStorage.removeItem(userKey);
  }
  return keep;
}
function putActive(keep: NonNullable<SavedAccount["keep"]>) {
  for (const [key, value] of Object.entries(keep.session)) if (sessionPattern.test(key)) localStorage.setItem(key, value);
  if (keep.linked) localStorage.setItem(linkedName, keep.linked);
  if (keep.device) localStorage.setItem(deviceName, keep.device);
}
async function quietSupabase() {
  // Only a sign-in library that is already running has to stop. Fetching it just for this held up the switch while it
  // came over the network, since the library is loaded only when it is needed.
  const running = (globalThis as { inchatSupabase?: { auth: { stopAutoRefresh: () => Promise<void> } } }).inchatSupabase;
  try { await running?.auth.stopAutoRefresh(); } catch { /* it stops with the page anyway */ }
}

/** Called after every sign-in: this account joins the list, or its name and photo are brought up to date. */
export function rememberAccount(person: { id: string; name: string; username?: string; avatarUrl?: string; email: string }) {
  const entry = { id: person.id, name: person.name, username: person.username ?? "", avatarUrl: person.avatarUrl ?? "", email: person.email };
  const known = accounts.find((item) => item.id === person.id);
  if (known && !known.keep && known.name === entry.name && known.username === entry.username && known.avatarUrl === entry.avatarUrl) return;
  write(known ? accounts.map((item) => item.id === person.id ? { ...item, ...entry, keep: undefined } : item) : [{ ...entry }, ...accounts]);
}

/** The other account's sign-in comes back and this one waits. */
export async function switchAccount(currentId: string, targetId: string) {
  const target = accounts.find((item) => item.id === targetId);
  if (!target?.keep || targetId === currentId) throw new Error(t("Sign in to that account again."));
  await quietSupabase();
  const keep = takeActive(true);
  write(accounts.map((item) => item.id === currentId ? { ...item, keep } : item.id === targetId ? { ...item, keep: undefined } : item));
  putActive(target.keep);
  window.location.replace("/");
}

/** Keeps this account waiting and opens the sign-in page for another one. */
export async function addAccount(currentId: string) {
  if (accounts.length >= maxAccounts) throw new Error(t("Up to {count} accounts fit on one device.", { count: maxAccounts }));
  await quietSupabase();
  const keep = takeActive(true);
  write(accounts.map((item) => item.id === currentId ? { ...item, keep } : item));
  window.location.replace("/?add-account=1");
}

/** After signing out: the account leaves the list and the next waiting one comes in, if there is one. */
export function afterSignOut(userId: string) {
  const rest = accounts.filter((item) => item.id !== userId);
  const next = rest.find((item) => item.keep);
  write(next ? rest.map((item) => item.id === next.id ? { ...item, keep: undefined } : item) : rest);
  if (!next?.keep) return false;
  putActive(next.keep);
  window.location.replace("/");
  return true;
}

/** Back from Add account without signing in: the waiting account comes back. */
export function cancelAdd() {
  const back = accounts.find((item) => item.keep);
  if (!back?.keep) return false;
  write(accounts.map((item) => item.id === back.id ? { ...item, keep: undefined } : item));
  putActive(back.keep);
  window.location.replace("/");
  return true;
}

/** Other accounts that can be switched to now. */
export const waitingAccounts = (currentId: string) => accounts.filter((item) => item.id !== currentId && item.keep);
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useAccounts = () => useSyncExternalStore(subscribe, () => accounts);
window.addEventListener("storage", (event) => { if (event.key === listKey) { accounts = read(); listeners.forEach((listener) => listener()); } });
