// How fast a finger moves at the moment it lets go. A quick flick counts even when it is short, as in native apps, and what
// it let go of travels on at that pace.
type Point = { at: number; place: number };
/** Only the last tenth of a second counts: what the finger did before that is not its speed now. */
const lately = 100;

export function follow(points: Point[], place: number, at: number) {
  points.push({ at, place });
  while (points.length > 2 && at - points[0].at > lately) points.shift();
}
/** Pixels in a millisecond; 0 when the finger stood still before it let go. */
export function paceOf(points: Point[], now: number) {
  const recent = points.filter(({ at }) => now - at <= lately);
  if (recent.length < 2) return 0;
  const first = recent[0], last = recent[recent.length - 1];
  return last.at > first.at ? (last.place - first.place) / (last.at - first.at) : 0;
}
/** How long the rest of the way takes at that pace: never slower than usual, never too quick to be seen. */
export const settleTime = (left: number, pace: number, usual: number) =>
  Math.round(Math.max(110, Math.min(usual, Math.abs(pace) > 0.05 ? (Math.abs(left) / Math.abs(pace)) * 1.4 : usual)));
/** A flick: quick, and long enough not to be a tap. */
export const isFlick = (moved: number, pace: number) => Math.abs(moved) > 24 && Math.abs(pace) > 0.45 && Math.sign(moved) === Math.sign(pace);
