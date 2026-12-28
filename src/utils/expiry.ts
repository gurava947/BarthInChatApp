// Disappearing messages: each goes when its time is up, also while its chat is open and the server has not said so yet.
// The rule is the server's (features.mjs): a message sent after the timer was set goes that long after it was sent.
import type { Chat } from "../types";

type Timed = Pick<Chat, "disappearSeconds" | "disappearSince" | "messages">;

/** The messages whose time is up, and when the next one's comes (null when none waits). */
export function dueNow(chats: readonly Timed[], now = Date.now()) {
  const due: number[] = [];
  let next: number | null = null;
  for (const { disappearSeconds, disappearSince, messages } of chats) {
    if (!disappearSeconds || !disappearSince) continue;
    for (const message of messages) {
      // One that is still on its way has no time of the server's yet.
      if (message.id < 0 || message.createdAt < disappearSince) continue;
      const at = Date.parse(message.createdAt) + disappearSeconds * 1000;
      if (at <= now) due.push(message.id);
      else if (next === null || at < next) next = at;
    }
  }
  return { due, next };
}
