// How fast this screen draws (60, 90, 120, 144…) and whether the phone keeps up. When it falls behind, the
// costly things go: less blur, still backgrounds, fewer grains of dust. They come back once it copes again.
import { useSyncExternalStore } from "react";
import { addGaps } from "./speedLog";

const root = document.documentElement;
const rates = [60, 72, 90, 120, 144, 165, 240];
const key = "inchat-slow";
const listeners = new Set<() => void>();
let rate = 60;
let slow = false;
let badTimes = 0;
let goodTimes = 0;
let counting = false;

const remember = (value: boolean) => {
  if (slow === value) return;
  slow = value;
  root.classList.toggle("is-slow", slow);
  try { if (slow) localStorage.setItem(key, String(Date.now())); else localStorage.removeItem(key); } catch { /* private window */ }
  listeners.forEach((listener) => listener());
};

/** The gaps between the next `count` frames, in milliseconds. */
const frames = (count: number) => new Promise<number[]>((resolve) => {
  const gaps: number[] = [];
  let last = 0;
  const frame = (time: number) => {
    if (last) gaps.push(time - last);
    last = time;
    if (gaps.length >= count || document.hidden) resolve(gaps);
    else requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
});

async function measure() {
  const gaps = (await frames(50)).sort((a, b) => a - b);
  if (gaps.length < 30) return;
  // The quicker half shows what the screen can do; the slower half may be the app still loading.
  const gap = gaps[Math.floor(gaps.length / 4)];
  rate = rates.reduce((best, value) => Math.abs(1000 / value - gap) < Math.abs(1000 / best - gap) ? value : best);
  root.style.setProperty("--frame", `${Math.round(1000 / rate)}ms`);
  listeners.forEach((listener) => listener());
}

/** Counts late frames for a moment while something is moving. */
async function count() {
  if (counting || document.hidden) return;
  counting = true;
  const gaps = await frames(Math.round(rate * 0.8));
  counting = false;
  if (gaps.length < rate * 0.5) return;
  addGaps(gaps);
  // Two frames missed at this screen's own rate: 18 ms on a 120 Hz screen, 33 ms on a 60 Hz one.
  const late = gaps.filter((gap) => gap > Math.max(15, 2200 / rate)).length / gaps.length;
  if (late > 0.22) { badTimes += 1; goodTimes = 0; }
  else if (late < 0.06) { goodTimes += 1; badTimes = 0; }
  if (badTimes >= 3) remember(true);
  else if (slow && goodTimes >= 12) remember(false);
}

export const isSlow = () => slow;
const state = () => `${rate} ${slow}`;
export function useFrames() {
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, state);
  return { rate, slow };
}

/** `onChange` runs when the phone falls behind, and when it copes again. */
export function watchFrames(onChange: () => void) {
  let was = slow;
  listeners.add(() => { if (slow !== was) { was = slow; onChange(); } });
  // A phone with little memory or few cores starts out light, and gets the full look once it has shown that it copes.
  const { deviceMemory = 8, hardwareConcurrency = 8 } = navigator as Navigator & { deviceMemory?: number };
  if (deviceMemory <= 2 || hardwareConcurrency <= 2) remember(true);
  // A phone that was slow within the last day starts out light.
  try { if (Date.now() - Number(localStorage.getItem(key) ?? 0) < 86_400_000) remember(true); } catch { /* private window */ }
  window.setTimeout(() => void measure(), 3500);
  // Not after a tap: that would count the drawing of a new page as a slow phone.
  for (const name of ["touchmove", "wheel"]) window.addEventListener(name, () => void count(), { passive: true });
}
