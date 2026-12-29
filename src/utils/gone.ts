// What was deleted on this screen. It leaves at once, while the server hears about it behind the scenes, and an answer that
// was already on its way may still hold it: everything read from the server passes through here, so it cannot flash back.
import type { BootstrapData } from "../types";

export type GoneKind = "message" | "call" | "post" | "update" | "note";
const gone = new Map<GoneKind, Set<string | number>>();

export function markGone(kind: GoneKind, ids: Iterable<string | number>) {
  const set = gone.get(kind) ?? new Set();
  for (const id of ids) set.add(id);
  gone.set(kind, set);
}
export const isGone = (kind: GoneKind, id: string | number) => gone.get(kind)?.has(id) === true;
/** The server refused: these may show again. */
export function bringBack(kind: GoneKind, ids: Iterable<string | number>) {
  const set = gone.get(kind);
  if (set) for (const id of ids) set.delete(id);
}

function without<T extends { id: string | number }>(kind: GoneKind, items: T[]): T[] {
  const set = gone.get(kind);
  return set?.size && items.some((item) => set.has(item.id)) ? items.filter((item) => !set.has(item.id)) : items;
}

/** The account's data without anything that was deleted here. The same object when there is nothing to take out. */
export function withoutGone(data: BootstrapData): BootstrapData {
  if (![...gone.values()].some((set) => set.size)) return data;
  let changed = false;
  const chats = data.chats.map((chat) => {
    const messages = without("message", chat.messages);
    if (messages === chat.messages) return chat;
    changed = true;
    return { ...chat, messages };
  });
  const next = { ...data, chats: changed ? chats : data.chats, calls: without("call", data.calls), feed: without("post", data.feed), updates: without("update", data.updates), notes: without("note", data.notes) };
  return next.chats === data.chats && next.calls === data.calls && next.feed === data.feed && next.updates === data.updates && next.notes === data.notes ? data : next;
}
