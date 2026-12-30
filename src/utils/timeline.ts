// The order of a chat: its messages and its calls in one list, with the days and the runs of messages worked out once.
type TimelineMessage = { id: number; clientId?: string | null; author: string; kind: string; senderName?: string | null; createdAt: string };
type TimelineCall = { id: number; createdAt: string };
export type TimelineItem<M, C> = (
  | { type: "message"; message: M }
  | { type: "call"; call: C }
) & { key: string; timestamp: string; at: number; newDay: boolean; starts: boolean; ends: boolean };

/** Messages one person sends within this time sit close together, as one group. */
const runGap = 300_000;
const byTime = (first: { at: number }, second: { at: number }) => first.at - second.at;
/** Sorts only when the list is out of order: it nearly always is in order already, and then this is one pass. */
const inOrder = <T extends { at: number }>(items: T[]) => items.some((item, index) => index > 0 && item.at < items[index - 1].at) ? items.sort(byTime) : items;

export function buildTimeline<M extends TimelineMessage, C extends TimelineCall>(messages: readonly M[], calls: readonly C[]): TimelineItem<M, C>[] {
  const blank = { newDay: false, starts: true, ends: true };
  const spoken = inOrder(messages.map((message): TimelineItem<M, C> => ({ type: "message", key: `message-${message.clientId ?? message.id}`, timestamp: message.createdAt, at: Date.parse(message.createdAt), message, ...blank })));
  // One call is one line, where it was made; the line tells what came of it.
  const rung = inOrder(calls.map((call): TimelineItem<M, C> => ({ type: "call", key: `call-${call.id}`, timestamp: call.createdAt, at: Date.parse(call.createdAt), call, ...blank })));
  // Both lists are in order, so one walk along them merges them: O(n + m).
  const items: TimelineItem<M, C>[] = [];
  for (let next = 0, call = 0; next < spoken.length || call < rung.length;) {
    items.push(call >= rung.length || (next < spoken.length && spoken[next].at <= rung[call].at) ? spoken[next++] : rung[call++]);
  }
  let day = "";
  items.forEach((item, index) => {
    const today = new Date(item.at).toDateString();
    item.newDay = today !== day;
    const before = items[index - 1];
    if (!item.newDay && before?.type === "message" && item.type === "message" && before.message.kind !== "notice" && item.message.kind !== "notice"
      && before.message.author === item.message.author && (item.message.author === "me" || before.message.senderName === item.message.senderName) && item.at - before.at < runGap) {
      before.ends = false;
      item.starts = false;
    }
    day = today;
  });
  return items;
}

type SealedState = { on: boolean; after: number; off?: boolean; offs?: readonly unknown[] };
/** Where a chat says that it is encrypted, once: under its name at the start, or in the place where it turned encrypted. */
export const sealPlace = (sealed: SealedState | undefined): "start" | "line" | "" => !sealed?.on ? "" : sealed.after > 0 ? "line" : "start";
/** Some of its messages went without encryption: before it began, or while somebody had it off. */
export const plainBefore = (sealed: SealedState | undefined) => Boolean(sealed && (sealed.after > 0 || sealed.offs?.length));

/** The key of the first row below the line of an encrypted chat, or "" when nothing stands below it yet. The chat turned
 *  encrypted after the message `after`, at the time `since`: a call that was over by then stays above the line. */
export function firstSealed(items: readonly TimelineItem<{ id: number }, { createdAt: string; endedAt?: string | null }>[], after: number, since?: string): string {
  // No message from before may end up below the line.
  let plain = items.length - 1;
  while (plain >= 0) {
    const item = items[plain];
    if (item.type === "message" && item.message.id > 0 && item.message.id <= after) break;
    plain -= 1;
  }
  const turned = since ? Date.parse(since) : Infinity;
  return items.find((item, index) => index > plain && (item.type === "message" ? item.message.id > after || item.message.id < 0 : Date.parse(item.call.endedAt ?? item.call.createdAt) >= turned))?.key ?? "";
}

/** The first item at or after a time, by halving: O(log n). */
export function indexAt(items: readonly { at: number }[], at: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (items[middle].at < at) low = middle + 1; else high = middle;
  }
  return low;
}
