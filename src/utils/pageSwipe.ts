/** What one swipe across the page does: exactly one page to the side, or nothing. A quick flick counts even when it is short. */
export function swipeStep(dx: number, dy: number, milliseconds: number): -1 | 0 | 1 {
  const far = Math.abs(dx);
  if (far < Math.abs(dy) * 1.35) return 0;
  const quick = far >= 32 && far / Math.max(1, milliseconds) > 0.45;
  if (far < 70 && !quick) return 0;
  return dx < 0 ? 1 : -1;
}
