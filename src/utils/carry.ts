// Carrying things with a finger or the mouse, and putting them down on something else.
import { animationsEnabled, buzz } from "./prefs";

export type Carry = {
  /** The little card that follows the finger. */
  label: string;
  count?: number;
  /** Whether something marked with data-drop can take it. */
  accepts: (drop: string) => boolean;
  /** Called with "" when it is let go over nothing. */
  onDrop: (drop: string) => void;
  onOver?: (drop: string, x: number, y: number) => void;
};

let carrying = false;
export const isCarrying = () => carrying;

/** Scrolls whatever is under the finger when it nears its edge. */
function nudge(x: number, y: number) {
  for (const box of document.querySelectorAll<HTMLElement>(".drag-dock, .tg-tabs, .chat-list, .message-area")) {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    if (x < left || x > right || y < top || y > bottom) continue;
    if (box.scrollWidth > box.clientWidth + 4) box.scrollLeft += x > right - 40 ? 9 : x < left + 40 ? -9 : 0;
    if (box.scrollHeight > box.clientHeight + 4) box.scrollTop += y > bottom - 60 ? 9 : y < top + 60 ? -9 : 0;
  }
}

/** The click that ends a drag is not a press. */
function swallowClick() {
  const stop = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
  window.addEventListener("click", stop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", stop, true), 80);
}

export function carry(x: number, y: number, { label, count = 1, accepts, onDrop, onOver }: Carry) {
  if (carrying) return;
  carrying = true;
  const card = document.createElement("div");
  card.className = `carry-card${count > 1 ? " is-many" : ""}`;
  card.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = label;
  card.append(text);
  if (count > 1) {
    const badge = document.createElement("b");
    badge.textContent = String(count);
    card.append(badge);
  }
  (document.querySelector(".app-shell") ?? document.body).append(card);
  document.documentElement.classList.add("is-carrying");
  window.getSelection()?.removeAllRanges();
  buzz(14);

  let over: HTMLElement | null = null;
  let at = { x, y };
  let frame = 0;
  const show = () => {
    card.style.transform = `translate3d(${at.x}px, ${at.y}px, 0)`;
    card.classList.toggle("is-left", at.x > window.innerWidth - 240);
    nudge(at.x, at.y);
    const spot = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>("[data-drop]") ?? null;
    const next = spot && accepts(spot.dataset.drop!) ? spot : null;
    if (next !== over) {
      over?.classList.remove("is-drop-target");
      next?.classList.add("is-drop-target");
      card.classList.toggle("is-over", Boolean(next));
      if (next) buzz(8);
      over = next;
    }
    if (next) onOver?.(next.dataset.drop!, at.x, at.y);
    frame = requestAnimationFrame(show);
  };
  const move = (event: PointerEvent) => { at = { x: event.clientX, y: event.clientY }; };
  const hold = (event: TouchEvent) => { if (event.cancelable) event.preventDefault(); };
  const stop = (dropped: boolean) => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", leave, true);
    window.removeEventListener("touchmove", hold);
    window.removeEventListener("keydown", key, true);
    document.documentElement.classList.remove("is-carrying");
    const drop = dropped ? over?.dataset.drop ?? "" : "";
    over?.classList.remove("is-drop-target");
    carrying = false;
    if (animationsEnabled()) void card.animate([{ opacity: 1 }, { opacity: 0, scale: drop ? 0.3 : 0.9 }], { duration: 160, easing: "ease-in", fill: "forwards" }).finished.finally(() => card.remove());
    else card.remove();
    onDrop(drop);
  };
  const up = () => { swallowClick(); stop(true); };
  const leave = () => stop(false);
  const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stop(false); } };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", leave, true);
  window.addEventListener("touchmove", hold, { passive: false });
  window.addEventListener("keydown", key, true);
  show();
}
