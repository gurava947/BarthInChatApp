// How fast INChat is on this device, for Settings › Power saving. It stays on the device and holds numbers only.
import { useEffect, useState } from "react";

export type SpeedNumbers = { start: number | null; taps: number[]; gaps: number[]; long: number };
const log: SpeedNumbers = { start: null, taps: [], gaps: [], long: 0 };
const keep = (list: number[], values: number[], most: number) => { list.push(...values); if (list.length > most) list.splice(0, list.length - most); };

/** The value that `share` of the list does not go over. */
export function atMost(list: number[], share: number) {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)];
}
/** The first screen is there. Called again later it changes nothing. A page opened in the background tells nothing. */
let hidden = typeof document !== "undefined" && document.hidden;
export function markStarted() { if (log.start === null && !hidden) log.start = Math.round(performance.now()); }
/** The gaps between frames while something moved (utils/frames.ts). */
export const addGaps = (gaps: number[]) => keep(log.gaps, gaps, 1200);

export function watchSpeed() {
  document.addEventListener("visibilitychange", () => { if (document.hidden) hidden = true; });
  const watch = (type: string, more: object, take: (entries: PerformanceEntry[]) => void) => {
    try { new PerformanceObserver((list) => take(list.getEntries())).observe({ type, buffered: true, ...more } as PerformanceObserverInit); } catch { /* this browser does not tell */ }
  };
  // From the finger to the next picture on the screen; quicker than 16 ms is not reported.
  watch("event", { durationThreshold: 16 }, (entries) => keep(log.taps, entries.filter(({ name }) => name === "click").map(({ duration }) => duration), 200));
  watch("longtask", {}, (entries) => { log.long += entries.length; });
}

export function useSpeed() {
  const [, again] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => again((turn) => turn + 1), 1000); return () => window.clearInterval(timer); }, []);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return { ...log, tap: atMost(log.taps, 0.75), frame: log.gaps.length >= 60 ? atMost(log.gaps, 0.95) : null, memory: memory ? Math.round(memory / 1_048_576) : null };
}
