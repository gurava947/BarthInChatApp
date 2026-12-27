// Unsent text per chat, kept on this device for the signed-in account. Leaving a chat keeps what was typed.
import { useSyncExternalStore } from "react";

type Drafts = Record<string, { text: string; at: string }>;
const listeners = new Set<() => void>();
let account = "";
let drafts: Drafts = {};
let saveTimer = 0;
const keyOf = (userId: string) => `inchat-drafts-${userId}`;

function read(userId: string): Drafts {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(userId)) ?? "{}") as Drafts;
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value?.text === "string" && value.text.trim()));
  } catch {
    return {};
  }
}

function save() {
  window.clearTimeout(saveTimer);
  if (!account) return;
  try {
    if (Object.keys(drafts).length) localStorage.setItem(keyOf(account), JSON.stringify(drafts));
    else localStorage.removeItem(keyOf(account));
  } catch { /* storage full or private window: kept for this visit */ }
}

function changed(soon = true) {
  listeners.forEach((listener) => listener());
  window.clearTimeout(saveTimer);
  if (soon) saveTimer = window.setTimeout(save, 300);
  else save();
}

/** Call when someone signs in (their id) or out (""). */
export function setDraftsAccount(userId: string) {
  if (userId === account) return;
  save();
  account = userId;
  drafts = userId ? read(userId) : {};
  listeners.forEach((listener) => listener());
}

export const getDraft = (chatId: string) => drafts[chatId]?.text ?? "";
export function setDraftText(chatId: string, text: string) {
  if (!chatId || getDraft(chatId) === text) return;
  const next = { ...drafts };
  if (text.trim()) next[chatId] = { text, at: new Date().toISOString() };
  else delete next[chatId];
  drafts = next;
  changed();
}
export function deleteDraft(chatId: string) {
  if (!drafts[chatId]) return;
  const next = { ...drafts };
  delete next[chatId];
  drafts = next;
  changed(false);
}
export function deleteAllDrafts() {
  drafts = {};
  changed(false);
}

/** Signing out: nothing that was typed stays on this device. */
export function wipeDrafts(userId: string) {
  if (account === userId) deleteAllDrafts();
  localStorage.removeItem(keyOf(userId));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useDrafts = () => useSyncExternalStore(subscribe, () => drafts);
export const useDraft = (chatId: string) => useSyncExternalStore(subscribe, () => getDraft(chatId));
window.addEventListener("pagehide", save);
