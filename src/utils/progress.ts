// The one small ring that shows a wait: an upload, a delete, a save. It sits in the middle of the screen,
// or in the middle of a video when the wait is about that video. Drawn by components/ProgressRing.tsx.
import { useSyncExternalStore } from "react";
import { mayMove } from "./prefs";

/** Where the ring goes: a CSS selector or an element to sit in the middle of. Nothing: the middle of the screen. */
export type RingTarget = string | Element | null | undefined;
export type RingState = { id: number; label: string; value: number; target: RingTarget; leaving: boolean };
export type Ring = {
  /** A measured share, 0 to 1. Stops the slow climb. */
  set: (fraction: number) => void;
  /** "n of m", for work that comes in pieces. */
  step: (finished: number, total: number) => void;
  /** New words for the ring, when the wait moves on to its next stage (shrinking a video, then sending it). */
  label: (text: string) => void;
  /** The work is over: the ring reads 100% for a moment, then goes. */
  done: () => void;
  /** The work failed or was cancelled: the ring goes now. */
  stop: () => void;
};
type Entry = RingState & { base: string; auto: boolean; startedAt: number };

/** How far an unmeasured wait may climb before the answer comes. */
const climbTo = 0.9;
/** Milliseconds for an unmeasured wait to cover about two thirds of that climb. */
const climbTime = 1200;
const stay = 360;

const entries = new Map<number, Entry>();
const listeners = new Set<() => void>();
let snapshot: RingState[] = [];
let counter = 0;
let ticker = 0;

function publish() {
  snapshot = [...entries.values()].map(({ id, label, value, target, leaving }) => ({ id, label, value, target, leaving }));
  listeners.forEach((listener) => listener());
}

/** An unmeasured wait eases up and never reaches the end by itself. Where nothing may move, it climbs in three steps. */
function eased(since: number) {
  const waited = performance.now() - since;
  if (!mayMove("interface")) return waited < 700 ? 0 : waited < 1800 ? 0.3 : waited < 3600 ? 0.6 : climbTo;
  return climbTo * (1 - Math.exp(-waited / climbTime));
}

function tick() {
  let changed = false;
  for (const entry of entries.values()) {
    if (!entry.auto || entry.leaving) continue;
    const value = eased(entry.startedAt);
    if (Math.abs(value - entry.value) < 0.004) continue;
    entry.value = value;
    changed = true;
  }
  if (changed) publish();
}

function keepTicking() {
  const wanted = [...entries.values()].some((entry) => entry.auto && !entry.leaving);
  if (wanted && !ticker) ticker = window.setInterval(tick, 100);
  else if (!wanted && ticker) { window.clearInterval(ticker); ticker = 0; }
}

/** Starts a ring. Without `auto: false` it climbs by itself until `done()`. */
export function showRing(label: string, options: { auto?: boolean; target?: RingTarget } = {}): Ring {
  const id = ++counter;
  const entry: Entry = { id, label, base: label, value: 0, target: options.target, leaving: false, auto: options.auto !== false, startedAt: performance.now() };
  entries.set(id, entry);
  publish();
  keepTicking();
  const live = () => entries.get(id) === entry && !entry.leaving;
  const change = (apply: () => void) => { if (!live()) return; apply(); publish(); keepTicking(); };
  return {
    set: (fraction) => change(() => { entry.auto = false; entry.value = Math.min(1, Math.max(0, fraction)); }),
    step: (finished, total) => change(() => {
      entry.auto = false;
      entry.value = total > 0 ? Math.min(1, Math.max(0, finished / total)) : 0;
      entry.label = total > 1 ? `${entry.base} ${Math.min(finished, total)} of ${total}` : entry.base;
    }),
    label: (text) => { if (entry.label !== text) change(() => { entry.label = text; entry.base = text; }); },
    done: () => change(() => {
      entry.auto = false;
      entry.value = 1;
      entry.leaving = true;
      window.setTimeout(() => { if (entries.get(id) === entry) { entries.delete(id); publish(); } }, mayMove("interface") ? stay : 220);
    }),
    stop: () => { if (entries.delete(id)) { publish(); keepTicking(); } },
  };
}

/** Shows the ring for as long as `task` runs. Resolves and rejects as `task` does. */
export async function withRing<T>(label: string, task: Promise<T> | ((ring: Ring) => Promise<T>), options: { auto?: boolean; target?: RingTarget } = {}): Promise<T> {
  const ring = showRing(label, options);
  try {
    const result = await (typeof task === "function" ? task(ring) : task);
    ring.done();
    return result;
  } catch (error) {
    ring.stop();
    throw error;
  }
}

/** The rings on the screen now, oldest first. */
export function useRings(): RingState[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => snapshot);
}
