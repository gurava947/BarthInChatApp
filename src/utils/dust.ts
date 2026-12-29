// How a deleted message (or chat, post…) leaves the screen. The person picks one in Settings.
import { buzz, getPrefs, mayMove, playSound, type DeleteAnimation } from "./prefs";
import type { Piece } from "./effects";
import { duration, easing } from "./motion";

type Restore = () => void;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
/** Waits for animations, but never longer than `limit`: hidden tabs pause them. */
const finish = (animations: Animation[], limit: number) => Promise.race([Promise.all(animations.map((item) => item.finished.catch(() => undefined))), wait(limit)]);
/** The drawing code is only fetched when something is deleted for the first time. */
const loadEffects = () => import("./effects").catch(() => null);
/** Called when a message's menu opens: by the time Delete is tapped the drawing code is here, and the animation starts at once. */
export const readyToDissolve = () => { if (mayMove("dust") && !["none", "slide"].includes(getPrefs().deleteAnimation)) void loadEffects(); };

function pieceOf(row: HTMLElement): Piece {
  const bubble = row.querySelector<HTMLElement>(".message-bubble, .call-history-event") ?? row;
  return { row, bubble, box: bubble.getBoundingClientRect(), way: row.classList.contains("mine") ? -1 : 1 };
}

/**
 * Changes the page, and lets everything that stands elsewhere afterwards glide there. Only transforms move,
 * so it stays smooth however long the list is.
 */
function glide(rows: HTMLElement[], change: () => void) {
  const lists = new Set(rows.map((row) => row.parentElement).filter((list) => list !== null));
  const others = [...lists].flatMap((list) => [...list.children]).filter((item) => !rows.includes(item as HTMLElement));
  const places = others.map((item) => item.getBoundingClientRect());
  change();
  const limit = window.innerHeight;
  // Everything is measured first and moved after: measuring between moves makes the browser lay the page out again each time.
  const after = others.map((item) => item.getBoundingClientRect());
  others.forEach((item, index) => {
    const now = after[index];
    const x = places[index].left - now.left;
    const y = places[index].top - now.top;
    if ((Math.abs(x) < 1 && Math.abs(y) < 1) || (Math.max(now.bottom, places[index].bottom) < -80 || Math.min(now.top, places[index].top) > limit + 80)) return;
    item.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: duration.slow, easing: easing.out });
  });
}

/** Wipes the bubble from one side to the other, at the pace the dust leaves it. */
function wipe({ bubble, way }: Piece) {
  const mask = `linear-gradient(${way > 0 ? 90 : 270}deg, transparent 45%, #000 55%)`;
  for (const [name, value] of [["mask-image", mask], ["mask-size", "220% 100%"], ["mask-repeat", "no-repeat"]]) {
    bubble.style.setProperty(name, value);
    bubble.style.setProperty(`-webkit-${name}`, value);
  }
  const [from, to] = way > 0 ? ["100% 0", "0% 0"] : ["0% 0", "100% 0"];
  return bubble.animate([{ maskPosition: from, webkitMaskPosition: from }, { maskPosition: to, webkitMaskPosition: to }] as Keyframe[], { duration: 600, fill: "forwards" });
}

/** A step back, then off to its own side. */
async function slide(pieces: Piece[]) {
  const moves = pieces.map(({ bubble, box, way }) => {
    const away = way < 0 ? window.innerWidth - box.left : -box.right;
    const side = way < 0 ? 1 : -1;
    return bubble.animate([
      { transform: "none", opacity: 1, easing: "cubic-bezier(.3, 0, .5, 1)" },
      { transform: `translateX(${side * -12}px) scale(.985)`, opacity: 1, offset: 0.26, easing: "cubic-bezier(.55, 0, .85, .35)" },
      { transform: `translateX(${away + side * 30}px) skewX(${side * -7}deg)`, opacity: 0.6 },
    ], { duration: 420, fill: "forwards" });
  });
  await finish(moves, 520);
  return moves;
}

/** Swells and wobbles like a soap bubble before it bursts. */
async function swell(pieces: Piece[]) {
  const moves = pieces.map(({ bubble }) => bubble.animate([
    { transform: "none" },
    { transform: "scale(1.06, .93)", offset: 0.22 },
    { transform: "scale(.97, 1.1)", offset: 0.44 },
    { transform: "scale(1.09, 1.02)", offset: 0.66 },
    { transform: "scale(1.06, 1.12)", offset: 0.84 },
    { transform: "scale(1.16, 1.18)" },
  ], { duration: 380, easing: "ease-in-out", fill: "forwards" }));
  await finish(moves, 520);
  return moves;
}

const sounds = { dust: "dust", slide: "dust", shatter: "glass", crumple: "paper", pop: "pop" } as const;

/**
 * Plays the chosen delete animation on everything the selector finds, then closes the gap.
 * `quiet`: no sound and no buzz, for what somebody else deleted. Returns a function that puts the elements back if the delete fails or is undone.
 */
export async function dissolve(selector: string, choice?: DeleteAnimation, keepPlace = false, quiet = false): Promise<Restore> {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(selector));
  if (!rows.length) return () => undefined;
  const style = choice ?? getPrefs().deleteAnimation;
  const leave = () => rows.forEach((row) => { if (keepPlace) row.style.visibility = "hidden"; else row.style.display = "none"; });
  const back = () => rows.forEach((row) => { row.style.visibility = ""; row.style.display = ""; });
  if (style === "none" || !mayMove("messages") || !mayMove("dust")) {
    // No motion: just hide the rows, so an undo can bring them back.
    leave();
    return back;
  }
  const moves: Animation[] = [];
  const bubbles: HTMLElement[] = [];
  // Rows scrolled out of view just go.
  const shown = rows.filter((row) => { const box = row.getBoundingClientRect(); return box.bottom > 0 && box.top < window.innerHeight; });
  if (shown.length) {
    const effects = style === "slide" ? null : await loadEffects();
    const pieces = shown.slice(0, 24).map(pieceOf);
    if (!quiet) { playSound(sounds[style]); buzz(14); }
    // The photo beside the last message of a run goes with it.
    for (const { row } of pieces) { const face = row.querySelector(".message-avatar-link"); if (face) moves.push(face.animate([{ opacity: 1 }, { opacity: 0 }], { duration: duration.slow, fill: "forwards" })); }
    if (style === "pop") moves.push(...await swell(pieces));
    const hide = () => pieces.forEach((piece) => {
      bubbles.push(piece.bubble);
      if (style === "dust") moves.push(wipe(piece));
      else piece.bubble.style.visibility = "hidden";
    });
    const playing = style === "slide" ? null : effects?.play(style, pieces.map((piece) => style === "pop" ? { ...piece, box: piece.bubble.getBoundingClientRect() } : piece), hide) ?? null;
    if (playing) await playing;
    else moves.push(...await slide(pieces));
  }
  if (keepPlace) leave(); else glide(rows, leave);
  return () => {
    moves.forEach((item) => item.cancel());
    bubbles.forEach((bubble) => {
      bubble.style.visibility = "";
      for (const name of ["mask-image", "mask-size", "mask-repeat"]) { bubble.style.removeProperty(name); bubble.style.removeProperty(`-webkit-${name}`); }
    });
    if (keepPlace) back(); else glide(rows, back);
  };
}
