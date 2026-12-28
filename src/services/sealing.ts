// The small door in front of encrypted chats: it decides whether sealed.ts, the worker and the library are needed at all.
import { useSyncExternalStore } from "react";
import type { Status } from "../e2ee/engine";

/** Where this device lists the chats it knows to be encrypted: ids and message numbers, nothing readable. */
export const listName = (userId: string) => `inchat-sealed-${userId}`;
export const knowsSealed = (userId: string) => localStorage.getItem(listName(userId)) !== null;

export type Sealing = typeof import("./sealed");
let loaded: Sealing | null = null;
let loading: Promise<Sealing> | null = null;
const waiting = new Set<() => void>();
export function loadSealing(): Promise<Sealing> {
  loading ??= import("./sealed").then((module) => { loaded = module; waiting.forEach((listener) => listener()); return module; }, (cause) => { loading = null; throw cause; });
  return loading;
}
/** The door as it stands: null while no encrypted chat has been needed. */
export const sealingNow = () => loaded;

export type SealingView = { me: string; status: Status; changed: Record<string, true> };
const subscribe = (listener: () => void) => {
  let stop = loaded?.subscribe(listener);
  const open = () => { stop ??= loaded?.subscribe(listener); listener(); };
  waiting.add(open);
  return () => { waiting.delete(open); stop?.(); };
};
/** What the screens show of this device's standing, or null while encryption is not in use. */
export const useSealingView = (): SealingView | null => useSyncExternalStore(subscribe, () => loaded ? loaded.now() : null);

/** Signing out of an account that used encryption: its keys, opened messages, drafts, unsent messages and kept files leave this device. */
export async function wipeAccount(userId: string) {
  if (!userId) return;
  // Files still waiting to go leave with the account, encrypted or not.
  await (await import("../utils/outbox")).dropFiles(userId);
  if (!loaded && !knowsSealed(userId)) return;
  const [sealing, { wipeOutbox }, { wipeDrafts }, { forgetMedia }] = await Promise.all([loadSealing(), import("../utils/outbox"), import("../utils/drafts"), import("../utils/mediaCache")]);
  wipeOutbox(userId);
  wipeDrafts(userId);
  await Promise.all([sealing.wipeSealing(userId), forgetMedia()]);
}
