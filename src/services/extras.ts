// Account-level lists (close friends, hidden words, restricted, favorites, reel interests, saved collections).
// Loaded once per account and saved to the server, so every page and device sees the same lists.
import { useSyncExternalStore } from "react";
import type { AccountExtras } from "../types";
import { api } from "./api";
import { afterStartup } from "./startup";

const empty: AccountExtras = { closeFriends: [], hideStoryFrom: [], hiddenWords: [], restricted: [], favorites: [], notInterested: [], interested: [], collections: [] };
let current: AccountExtras = empty;
let loadedFor = "";
const listeners = new Set<() => void>();
const publish = (next: AccountExtras) => {
  current = next;
  listeners.forEach((listener) => listener());
};

export function loadExtras(userId: string) {
  if (loadedFor === userId) return;
  loadedFor = userId;
  void afterStartup().then(() => api.getSettings(userId)).then((result) => { if (loadedFor === userId) publish({ ...empty, ...result.extras }); }).catch(() => undefined);
}

/** Saves one or more lists. The screen updates at once and goes back if the server refuses. */
export async function saveExtras(userId: string, update: Partial<AccountExtras>) {
  const previous = current;
  publish({ ...current, ...update });
  try {
    publish({ ...empty, ...(await api.saveExtras(userId, update)).extras });
  } catch (error) {
    publish(previous);
    throw error;
  }
}

/** Adds or removes one value from a list. */
export const toggleInList = (userId: string, key: Exclude<keyof AccountExtras, "collections">, value: string, on?: boolean) => {
  const list = current[key];
  const add = on ?? !list.includes(value);
  const next = add ? [...list.filter((item) => item !== value), value] : list.filter((item) => item !== value);
  // The server keeps 500 in a list. What was marked long ago makes room, or nothing more could be marked.
  return saveExtras(userId, { [key]: key === "interested" || key === "notInterested" ? next.slice(-500) : next });
};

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
