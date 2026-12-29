// On a phone, opening something slides its screen in over the old one, and going back slides it off again. The
// browser moves two pictures of the page, so it stays smooth however much the page itself has to do.
import { flushSync } from "react-dom";
import { mayMove } from "./prefs";
import { duration as times, easing } from "./motion";

type Mover = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };
let turn = 0;

export function slideScreen(way: "in" | "out", change: () => void) {
  const page = document as Mover;
  if (!page.startViewTransition || window.innerWidth >= 768 || page.hidden || !mayMove("interface")) return change();
  const root = document.documentElement;
  const mine = turn += 1;
  root.dataset.screen = way;
  const move = page.startViewTransition(() => flushSync(change));
  void move.finished.catch(() => undefined).finally(() => { if (mine === turn) delete root.dataset.screen; });
}

/** Lets things that now stand somewhere else glide there from where they were. */
export function glideFrom(items: Iterable<Element>, x: number, y: number, duration: number = times.slow) {
  // Measured first, moved after, so the page is laid out once.
  const height = window.innerHeight;
  const shown = [...items].filter((item) => {
    const { top, bottom } = item.getBoundingClientRect();
    return bottom + Math.max(0, y) >= 0 && top + Math.min(0, y) <= height;
  });
  for (const item of shown) item.animate([{ transform: `translate3d(${x}px, ${y}px, 0)` }, { transform: "none" }], { duration, easing: easing.out });
}
