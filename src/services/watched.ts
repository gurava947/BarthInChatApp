// What this person watches, for the History page. Shown there at once, and sent to the server a few at a time.
import { api } from "./api";

let owner = "";
/** Watched since the app was opened, the latest first. */
let seen: string[] = [];
let waiting: string[] = [];
let timer = 0;

async function send() {
  window.clearTimeout(timer);
  timer = 0;
  const ids = waiting.splice(0, 50);
  if (!ids.length) return;
  // Without a network they go along with the next ones.
  try { await api.keepWatched(owner, ids); } catch { waiting = [...ids, ...waiting].slice(-200); }
}
/** Called once a video has played for a few seconds. */
export function watched(userId: string, postId: string) {
  if (owner !== userId) { owner = userId; seen = []; waiting = []; }
  if (seen[0] === postId) return;
  seen = [postId, ...seen.filter((id) => id !== postId)].slice(0, 500);
  waiting = [...waiting.filter((id) => id !== postId), postId];
  timer ||= window.setTimeout(() => void send(), 8000);
}
document.addEventListener("visibilitychange", () => { if (document.hidden) void send(); });

export const watchedNow = (userId: string) => (owner === userId ? seen : []);
/** Out of the history: one post, or all of them. */
export function forgetWatched(postId = "") {
  seen = postId ? seen.filter((id) => id !== postId) : [];
  waiting = postId ? waiting.filter((id) => id !== postId) : [];
}
