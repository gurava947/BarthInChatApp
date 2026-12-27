// People from the phone's contacts. The Android app reads the address book and hands it over behind the # of INChat's address
// (android/, ContactsActivity); in Chrome a person picks contacts one by one instead.
import { api } from "../services/api";
import { readContacts, type Contacts } from "./contactList";
import { onAndroid, onHomeScreen } from "./push";

type ContactPicker = { select: (fields: string[], options: { multiple: boolean }) => Promise<{ email?: string[]; tel?: string[] }[]> };

const askedKey = "inchat-contacts-asked";
const syncedKey = (userId: string) => `inchat-contacts-synced-${userId}`;

/** What the app brought back when this page opened. Taken off the address at once, so that it is not kept in the history. */
let brought: Contacts | "refused" | null = null;
if (typeof window !== "undefined" && window.location.hash.startsWith("#contacts=")) {
  // Only an answer to a question asked here a moment ago counts; any other page can make such a link too.
  const asked = Number(localStorage.getItem(askedKey) ?? 0);
  if (Date.now() - asked < 10 * 60_000) brought = readContacts(window.location.hash);
  localStorage.removeItem(askedKey);
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
}
/** Gives what was brought once. */
export function takeContacts() {
  const taken = brought;
  brought = null;
  return taken;
}

const picker = () => "ContactsManager" in window ? (navigator as Navigator & { contacts?: ContactPicker }).contacts : undefined;
/** "app": every contact, through the Android app. "pick": chosen ones, in Chrome. "": this device cannot. */
export const contactsWay = () => onAndroid() && onHomeScreen() ? "app" : picker() ? "pick" : "";

/** Leaves for the app's permission question; INChat opens again with the answer. Without the app, or with an older one, its download page opens. */
export function askAppForContacts() {
  localStorage.setItem(askedKey, String(Date.now()));
  window.location.href = `intent://contacts#Intent;scheme=inchat;package=com.gurava947.inchat;S.browser_fallback_url=${encodeURIComponent(`${window.location.origin}/get/`)};end`;
}

/** Null when nobody was chosen. */
export async function pickContacts(): Promise<Contacts | null> {
  const chosen = await picker()!.select(["email", "tel"], { multiple: true });
  return chosen.length ? { emails: chosen.flatMap((item) => item.email ?? []), phones: chosen.flatMap((item) => item.tel ?? []) } : null;
}

export async function findContacts(userId: string, { emails, phones }: Contacts, all: boolean) {
  const { ids } = await api.fromContacts(emails, phones, all);
  localStorage.setItem(syncedKey(userId), String(Date.now()));
  return ids;
}
export async function forgetContacts(userId: string) {
  await api.forgetContacts();
  localStorage.removeItem(syncedKey(userId));
}
/** When contacts were last compared on this device; 0 when never. */
export const contactsSyncedAt = (userId: string) => Number(localStorage.getItem(syncedKey(userId)) ?? 0);
