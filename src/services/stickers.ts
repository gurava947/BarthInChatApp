// The stickers a person made from their photos. They belong to the account, so every device shows the same ones.
import { useSyncExternalStore } from "react";
import type { MediaFile } from "../types";
import { api } from "./api";

/** Up to 1.30.0 they stayed on the device they were made on. */
const olderKey = "inchat-my-stickers";
const listeners = new Set<() => void>();
let account = "";
let stickers: MediaFile[] = [];
let asked: Promise<void> | null = null;

const show = (userId: string, next: MediaFile[]) => {
  if (userId !== account) return;
  stickers = next;
  listeners.forEach((listener) => listener());
};
/** Call when someone signs in (their id) or out (""). */
export function setStickersAccount(userId: string) {
  if (userId === account) return;
  account = userId;
  asked = null;
  stickers = [];
  listeners.forEach((listener) => listener());
}

export async function addSticker(file: File) {
  const mine = account;
  const media = await api.uploadMedia(mine, file);
  show(mine, await api.keepSticker(mine, media.id));
}
export async function dropSticker(id: string) {
  const mine = account;
  const before = stickers;
  show(mine, stickers.filter((one) => one.id !== id));
  try { show(mine, await api.dropSticker(mine, id)); } catch (cause) { show(mine, before); throw cause; }
}

const olderOnes = (): string[] => { try { return JSON.parse(localStorage.getItem(olderKey) ?? "[]") as string[]; } catch { return []; } };
/** Moves the ones that were kept on this device into the account, the oldest first, so that the newest stays in front. */
async function bringOlder() {
  for (let left = olderOnes(); left.length && account; left = olderOnes()) {
    const blob = await (await fetch(left[left.length - 1])).blob();
    await addSticker(new File([blob], "sticker-bounce-own.webp", { type: blob.type }));
    if (left.length > 1) localStorage.setItem(olderKey, JSON.stringify(left.slice(0, -1)));
    else localStorage.removeItem(olderKey);
  }
}
/** Reads them from the account. Again only when something changed on another device, or when it did not work before. */
export function loadStickers(again = false) {
  const mine = account;
  if (!mine || (asked && !again)) return;
  asked = api.stickers(mine).then((list) => show(mine, list)).then(bringOlder).catch(() => { asked = null; });
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useStickers = () => useSyncExternalStore(subscribe, () => stickers);
