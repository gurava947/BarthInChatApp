// The small ring that shows a wait (see utils/progress.ts): 56 px, the percentage inside, no card behind it.
// It is in the middle of the screen, or in the middle of a video when the wait is about that video.
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { usePrefs } from "../utils/prefs";
import { useRings, type RingState, type RingTarget } from "../utils/progress";

/** The middle of what shows of the target, or nothing when it is not on the screen. */
function middleOf(target: RingTarget): { x: number; y: number } | null {
  const element = typeof target === "string" ? document.querySelector(target) : target;
  if (!element?.isConnected) return null;
  const box = element.getBoundingClientRect();
  const left = Math.max(box.left, 0), right = Math.min(box.right, window.innerWidth);
  const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, window.innerHeight);
  return right - left < 8 || bottom - top < 8 ? null : { x: (left + right) / 2, y: (top + bottom) / 2 };
}

export function ProgressRing({ ring, slot = 0 }: { ring: RingState; /** Pixels to the side, when two rings share the middle. */ slot?: number }) {
  const node = useRef<HTMLDivElement>(null);
  const percent = Math.round(ring.value * 100);
  // A ring on a video follows it, because the page may scroll or the video may move while the wait lasts.
  useLayoutEffect(() => {
    const element = node.current;
    if (!element || !ring.target) return;
    let frame = 0;
    const place = () => {
      const spot = middleOf(ring.target);
      element.style.left = spot ? `${spot.x}px` : "";
      element.style.top = spot ? `${spot.y}px` : "";
      frame = requestAnimationFrame(place);
    };
    place();
    return () => { cancelAnimationFrame(frame); element.style.left = ""; element.style.top = ""; };
  }, [ring.target]);
  return <div ref={node} className={`progress-ring${ring.leaving ? " is-leaving" : ""}`} role="progressbar" aria-label={ring.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${ring.label}, ${percent}%`} style={{ "--slot": `${slot}px` } as CSSProperties}>
    <svg viewBox="0 0 56 56" aria-hidden="true">
      <circle className="ring-track" cx="28" cy="28" r="25" />
      <circle className="ring-arc" cx="28" cy="28" r="25" pathLength="100" style={{ strokeDashoffset: 100 - percent }} />
    </svg>
    <b aria-hidden="true">{percent}%</b>
  </div>;
}

/** Draws every ring that is waiting. Placed once, inside the app, so the theme and the glass reach it. */
export function ProgressHost() {
  const rings = useRings();
  usePrefs();
  const loose = rings.filter((ring) => !ring.target);
  return <>{rings.map((ring) => <ProgressRing key={ring.id} ring={ring} slot={ring.target ? 0 : (loose.indexOf(ring) - (loose.length - 1) / 2) * 64} />)}</>;
}
