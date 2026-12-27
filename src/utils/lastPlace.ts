// Where INChat was when it was closed: the open chat and the message at the top of the screen. Opening it again goes back there.
type Spot = { user: string; chat: string; message?: number; at: number };
const key = "inchat-last-place";
/** After half a day a person starts afresh. */
const freshFor = 12 * 3_600_000;

function read(): Spot | null {
  try {
    const spot = JSON.parse(localStorage.getItem(key) ?? "null") as Spot | null;
    return spot && typeof spot.chat === "string" && Date.now() - spot.at < freshFor ? spot : null;
  } catch { return null; }
}
const write = (spot: Spot | null) => {
  try { if (spot) localStorage.setItem(key, JSON.stringify(spot)); else localStorage.removeItem(key); } catch { /* not kept */ }
};
/** What was there when this page opened. Read once, before anything new is written over it. */
let found = read();

export const lastChat = (user: string) => found?.user === user ? found.chat : "";
/** The message to go back to in this chat. It is given one time only. */
export function takeSpot(chat: string) {
  const message = found?.chat === chat ? found.message ?? 0 : 0;
  found = null;
  return message;
}
export const keepChat = (user: string, chat: string) => write(chat ? { user, chat, at: Date.now() } : null);
/** Called when INChat goes out of sight. 0: the chat stood at its end. */
export function keepSpot(user: string, chat: string, message: number) {
  write({ user, chat, at: Date.now(), ...(message > 0 ? { message } : {}) });
}
