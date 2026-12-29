// The sound of reels and of the videos in the feed: one switch for both while INChat is open.
// Reels remember it on this phone. The feed starts silent each time, so that opening INChat makes no noise.
import { useSyncExternalStore } from "react";

type Place = "reels" | "feed";
const keptKey = "inchat-reel-sound";
const kept = () => { try { return localStorage.getItem(keptKey) === "1"; } catch { return false; } };

let on: Record<Place, boolean> = { reels: kept(), feed: false };
/** The browser gives no sound before the first tap. The choice stays as it was. */
let refused = false;
/** The mute key of a keyboard turned it off, so the same key turns it on again. */
let byKey = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

/** What is heard now, which is what the button shows. */
export const hasSound = (place: Place) => on[place] && !refused;
export function onSound(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setSound(next: boolean) {
  on = { reels: next, feed: next };
  byKey = false;
  allowed();
  try { localStorage.setItem(keptKey, next ? "1" : "0"); } catch { /* silent again the next time */ }
  tell();
}

const touches = ["pointerup", "click", "keydown"] as const;
/** The first tap or key is what the browser was waiting for. */
function touched(event: Event) {
  // A button acts on the click that follows; the sound button would turn the sound straight off again.
  if (event.type === "pointerup" && (event.target as Partial<Element> | null)?.closest?.("button, input, a")) return;
  if (["Escape", "AudioVolumeDown", "AudioVolumeMute"].includes((event as KeyboardEvent).key)) return;
  allowed();
  tell();
}
function allowed() {
  refused = false;
  for (const touch of touches) removeEventListener(touch, touched);
}
/** The browser did not let a video start with its sound. */
export function soundRefused() {
  if (refused || !(on.reels || on.feed)) return;
  refused = true;
  for (const touch of touches) addEventListener(touch, touched);
  tell();
}

/**
 * The volume keys of a keyboard, by the name the browser gives them. True when the key was one of them.
 * Browsers on phones tell a page nothing about the buttons on the side, and no browser tells how loud it is.
 */
export function soundKey(key: string) {
  if (key === "AudioVolumeUp") {
    if (!hasSound("reels")) setSound(true);
  } else if (key === "AudioVolumeMute") {
    if (hasSound("reels")) { setSound(false); byKey = true; } else if (byKey) setSound(true);
  } else return key === "AudioVolumeDown";
  return true;
}

export function useVideoMuted(place: Place): [boolean, (muted: boolean) => void] {
  const sound = useSyncExternalStore(onSound, () => hasSound(place));
  return [!sound, (muted) => setSound(!muted)];
}
