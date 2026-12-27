// Account-level lists (close friends, hidden words, restricted, favorites, reel interests, saved collections).
// Loaded once per account and saved to the server, so every page and device sees the same lists.
import { useSyncExternalStore } from "react";
import type { AccountExtras } from "../types";
import { api } from "./api";
import { afterStartup } from "./startup";

const empty: AccountExtras = { closeFriends: [], hideStoryFrom: [], hiddenWords: [], restricted: [], favorites: [], notInterested: [], interested: [], collections: [] };
/** What the server is known to hold, and what the screen shows while a change is on its way there. */
let known: AccountExtras = empty;
let current: AccountExtras = empty;
let loadedFor = "";
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const publish = (next: AccountExtras) => {
  current = next;
  listeners.forEach((listener) => listener());
};

/** One reading for each account; one that failed is tried again by whoever needs the lists next. */
function load(userId: string) {
  if (loading && loadedFor === userId) return loading;
  if (loadedFor !== userId) publish(known = empty);
  loadedFor = userId;
  const mine = afterStartup().then(() => api.getSettings(userId)).then((result) => {
    if (loadedFor === userId) publish(known = { ...empty, ...result.extras });
  });
  loading = mine;
  mine.catch(() => { if (loading === mine) loading = null; });
  return mine;
}

export const loadExtras = (userId: string) => { void load(userId).catch(() => undefined); };

let waiting = 0;
let queue: Promise<unknown> = Promise.resolve();

/** Saves one or more lists, worked out from the lists as they are now. The server replaces a whole list, so nothing is
    sent before the account's own lists are here: a list made from an empty one would wipe them. The screen updates at
    once and goes back if the server refuses. Changes go one after another, so an earlier answer never undoes a later one. */
export async function saveExtras(userId: string, change: (now: AccountExtras) => Partial<AccountExtras>) {
  await load(userId);
  const update = change(current);
  publish({ ...current, ...update });
  waiting += 1;
  const sent = queue.then(() => api.saveExtras(userId, update));
  queue = sent.catch(() => undefined);
  try {
    const { extras } = await sent;
    if (loadedFor === userId) known = { ...empty, ...extras };
  } finally {
    waiting -= 1;
    if (!waiting && loadedFor === userId) publish(known);
  }
}

/** Adds or removes one value from a list. */
export const toggleInList = (userId: string, key: Exclude<keyof AccountExtras, "collections">, value: string, on?: boolean) => saveExtras(userId, (now) => {
  const list = now[key];
  return { [key]: on ?? !list.includes(value) ? [...new Set([...list, value])] : list.filter((item) => item !== value) };
});

export const getExtras = () => current;
export function useExtras() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, getExtras);
}

/** True when a text contains one of the account's hidden words (whole words, any case). */
export function hasHiddenWord(text: string, words: string[]) {
  if (!words.length || !text) return false;
  const lower = text.toLowerCase();
  return words.some((word) => {
    const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "u").test(lower);
  });
}
