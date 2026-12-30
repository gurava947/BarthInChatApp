// Long lists are drawn in parts: what fills the screen at once, the rest a few rows at a time while nobody waits for them.
// Drawing everything in one go made the first picture of a page late, by many frames on a slow phone.
import { startTransition, useEffect, useState } from "react";

type Idle = Window & { requestIdleCallback?: (work: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
/** Runs the work when the page has a moment, after the wait at the earliest. The answer takes it back. */
export function whenIdle(work: () => void, wait = 0) {
  const page = window as Idle;
  let idle = 0;
  const timer = window.setTimeout(() => { if (page.requestIdleCallback) idle = page.requestIdleCallback(work, { timeout: 700 }); else work(); }, wait);
  return () => { window.clearTimeout(timer); if (idle) page.cancelIdleCallback?.(idle); };
}

/** How many rows are drawn after the next part; never fewer than fit. */
export const nextCount = (count: number, total: number, step: number) => Math.min(total, count + step);

/** How many rows of a list to draw now. `whole`: all at once, for a list that opens at a place further down. */
export function useInSteps(total: number, first: number, step: number, whole = false) {
  const [count, setCount] = useState(whole ? total : first);
  useEffect(() => {
    if (count >= total) return;
    // The page that has just come in moves first.
    return whenIdle(() => startTransition(() => setCount((now) => nextCount(now, total, step))), count === first ? 420 : 30);
  }, [count, total, first, step]);
  return count;
}
