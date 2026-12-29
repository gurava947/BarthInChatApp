// The one place for how long things move and how they ease. CSS reads the same values from theme/motion.css.
// Only transform and opacity move, between 150 and 300 ms. Everything checks mayMove(), which is false when the phone
// asks for less motion (prefers-reduced-motion), in power saving, or when Settings switched that part off.
import { mayMove, type MovingPart } from "./prefs";

export const duration = { fast: 150, base: 220, slow: 300 } as const;
export const easing = {
  /** Things that arrive: quick start, soft landing. */
  out: "cubic-bezier(.22, .9, .28, 1)",
  /** Things that follow a finger and are let go. */
  glide: "cubic-bezier(.32, .72, 0, 1)",
  /** Things that leave. */
  in: "cubic-bezier(.4, 0, .9, .6)",
} as const;

/** Plays a move on an element when that part may move. Returns the animation, or null when nothing moves. */
export function move(element: Element, keyframes: Keyframe[], part: MovingPart = "interface", time: number = duration.base, ease: string = easing.out) {
  if (!mayMove(part)) return null;
  return element.animate(keyframes, { duration: time, easing: ease });
}

/** Grows an element from the place and size of another box (a thumbnail) to where it stands now. */
export function growFrom(element: HTMLElement, from: DOMRect, target: DOMRect = element.getBoundingClientRect()) {
  if (!target.width || !target.height || !from.width) return null;
  const x = from.left + from.width / 2 - (target.left + target.width / 2);
  const y = from.top + from.height / 2 - (target.top + target.height / 2);
  const scale = from.width / target.width;
  return move(element, [{ transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})` }, { transform: "none" }], "interface", duration.slow);
}
