// A small window that follows one finger anywhere, grows and shrinks between two, and glides to the nearer side when let
// go. While it moves nothing is laid out and React draws nothing: only a transform changes, once for each frame the screen
// shows, so it keeps up with 120 and 165 Hz screens.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { fit, pinched, restingPlace, springStep, stretched, wholeScreen, widest, type Room, type Size, type Spot } from "../utils/floating";
import { mayMove } from "../utils/prefs";

function savedSpot(storageKey: string): Spot | null {
  try {
    const spot = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Spot | null;
    return spot && [spot.x, spot.y, spot.width].every(Number.isFinite) ? spot : null;
  } catch { return null; }
}
/** The strip at the top of the app (CallOverlay.tsx) stays free. Measured when the window opens, not at every step of a finger. */
let strip = 0;
const measureStrip = () => { strip = document.getElementById("call-strip")?.offsetHeight ?? 0; };
const room = (): Room => ({ width: window.innerWidth, height: window.innerHeight, margin: 10, top: strip });

type Point = { x: number; y: number };
type Grip = { kind: "move" | "size" | "pinch"; from: Spot; start: Point & { apart: number }; moved: boolean };

type Shape = {
  /** Its place and size are remembered under this name. */
  name: string;
  /** Height ÷ width of the window, so it keeps its shape while its size changes. */
  ratio: number;
  start: number; least: number; most: number;
  /** It shrinks from the whole screen, and grows back to it. */
  fromWhole?: boolean;
};
export function useFloating(active: boolean, { name, ratio, fromWhole = false, ...limits }: Shape, onTap?: () => void) {
  const storageKey = `inchat-${name}`;
  const box = useRef<HTMLDivElement>(null);
  const size = useRef<Size>({ ratio, ...limits });
  size.current = { ratio, least: limits.least, most: limits.most };
  /** Where it rests, as React knows it. */
  const [rest, setRest] = useState<Spot>(() => savedSpot(storageKey) ?? { x: 100_000, y: 124, width: limits.start });
  const [moving, setMoving] = useState(false);
  /** Where it is on the screen right now, and the width it is laid out at. */
  const now = useRef(rest);
  const laidOut = useRef(rest.width);
  const grip = useRef<Grip | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const trail = useRef<(Point & { at: number })[]>([]);
  const frame = useRef(0);

  const draw = () => {
    const { x, y, width } = now.current;
    if (box.current) box.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${width / laidOut.current})`;
  };
  const drawSoon = () => { if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; draw(); }); };
  const stop = () => { cancelAnimationFrame(frame.current); frame.current = 0; };
  const grow = (width: number) => Math.min(1.7, Math.max(0.85, width / limits.start)).toFixed(3);
  /** The movement is over: the window is laid out at its new size, and the picture in it is sharp again. */
  const settle = (spot: Spot) => {
    stop();
    now.current = spot;
    laidOut.current = spot.width;
    setRest(spot);
    // Written here too, all in one go: React may think nothing changed (the same place as before), or draw a frame later,
    // and for that frame the window would jump back to its old size.
    if (box.current) {
      box.current.style.width = `${spot.width}px`;
      box.current.style.height = `${Math.round(spot.width * ratio)}px`;
      box.current.style.setProperty("--grow", grow(spot.width));
    }
    draw();
    try { localStorage.setItem(storageKey, JSON.stringify(spot)); } catch { /* not kept */ }
  };
  const glideTo = (target: Spot, speed: Point) => {
    stop();
    if (!mayMove("interface")) return settle(target);
    let last = performance.now();
    const speeds = { x: speed.x * 1000, y: speed.y * 1000, width: 0 };
    const step = (time: number) => {
      // A frame that came late (the page was busy) does not make it jump.
      const dt = Math.min(0.05, Math.max(0.001, (time - last) / 1000));
      last = time;
      const spot = { ...now.current };
      let still = true;
      for (const key of ["x", "y", "width"] as const) {
        [spot[key], speeds[key]] = springStep(spot[key], speeds[key], target[key], dt);
        if (Math.abs(spot[key] - target[key]) > 0.4 || Math.abs(speeds[key]) > 12) still = false;
      }
      now.current = spot;
      if (still) return settle(target);
      draw();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const wasActive = useRef(false);
  useLayoutEffect(() => {
    const before = wasActive.current;
    wasActive.current = active;
    const moves = fromWhole && mayMove("interface");
    if (!active) {
      // From where it was, the whole call grows back over the screen.
      const { x, y, width } = now.current;
      if (before && moves) box.current?.animate?.([{ transformOrigin: "0 0", transform: `translate3d(${x}px, ${y}px, 0) scale(${width / window.innerWidth})` }, { transformOrigin: "0 0", transform: "none" }], { duration: 280, easing: "cubic-bezier(.2, .8, .2, 1)" });
      return;
    }
    measureStrip();
    const target = restingPlace(rest, { x: 0, y: 0 }, room(), size.current);
    if (moves) {
      laidOut.current = target.width;
      now.current = wholeScreen(room(), size.current);
      draw();
      glideTo(target, { x: 0, y: 0 });
    } else settle(target);
    const refit = () => { measureStrip(); settle(restingPlace(now.current, { x: 0, y: 0 }, room(), size.current)); };
    window.addEventListener("resize", refit);
    return () => { window.removeEventListener("resize", refit); stop(); fingers.current.clear(); grip.current = null; setMoving(false); };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const middle = () => {
    const [one, two = one] = [...fingers.current.values()];
    return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
  };
  const hold = (kind: Grip["kind"], moved: boolean) => {
    stop();
    trail.current = [];
    grip.current = { kind, from: { ...now.current }, start: middle(), moved };
  };
  // The window is small and two fingers hardly fit on it: while one holds it, the other may be put down anywhere.
  useEffect(() => {
    if (!active || !moving) return;
    const second = (event: globalThis.PointerEvent) => {
      if (fingers.current.size !== 1 || fingers.current.has(event.pointerId) || box.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      try { box.current?.setPointerCapture(event.pointerId); } catch { return; }
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      hold("pinch", true);
    };
    window.addEventListener("pointerdown", second, { capture: true });
    return () => window.removeEventListener("pointerdown", second, { capture: true });
  }, [active, moving]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = (kind: "move" | "size") => (event: PointerEvent<HTMLElement>) => {
    if (!active || event.button > 0) return;
    // A second finger may land anywhere on the window; the first one leaves the buttons alone.
    if (kind === "move" && !fingers.current.size && event.target instanceof Element && event.target.closest("button, .float-corner")) return;
    if (fingers.current.size >= 2) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    hold(fingers.current.size === 2 ? "pinch" : kind, Boolean(grip.current?.moved));
    setMoving(true);
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const held = grip.current;
    if (!held || !fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const point = middle();
    const dx = point.x - held.start.x;
    const dy = point.y - held.start.y;
    if (!held.moved && held.kind !== "pinch" && Math.hypot(dx, dy) < 5) return;
    held.moved = true;
    if (held.kind === "pinch") now.current = pinched(held.from, held.start, point, room(), size.current);
    else if (held.kind === "size") now.current = { ...held.from, width: stretched(held.from.width + Math.max(dx, dy / size.current.ratio), size.current.least, widest(room(), size.current)) };
    else now.current = { ...held.from, x: held.from.x + dx, y: held.from.y + dy };
    trail.current.push({ x: point.x, y: point.y, at: event.timeStamp });
    if (trail.current.length > 6) trail.current.shift();
    drawSoon();
  };
  const end = (event: PointerEvent<HTMLElement>) => {
    const held = grip.current;
    if (!fingers.current.delete(event.pointerId) || !held) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    // One finger of two was lifted: the other one goes on moving it.
    if (fingers.current.size) { hold("move", held.moved); return; }
    grip.current = null;
    setMoving(false);
    if (!held.moved) { if (event.type === "pointerup" && held.kind === "move") onTap?.(); return; }
    const first = trail.current[0];
    const last = trail.current[trail.current.length - 1];
    const time = last && first ? last.at - first.at : 0;
    // A finger that rested before letting go does not throw the window.
    const speed = held.kind === "move" && time > 0 && event.timeStamp - last.at < 60 ? { x: (last.x - first.x) / time, y: (last.y - first.y) / time } : { x: 0, y: 0 };
    glideTo(held.kind === "size" ? fit(now.current, room(), size.current) : restingPlace(now.current, speed, room(), size.current), speed);
  };

  const spot = active ? fit(rest, room(), size.current) : rest;
  return {
    box,
    moving,
    style: active ? { left: 0, top: 0, width: spot.width, height: Math.round(spot.width * ratio), transformOrigin: "0 0", transform: `translate3d(${spot.x}px, ${spot.y}px, 0) scale(1)`, "--grow": grow(spot.width) } as CSSProperties : undefined,
    drag: active ? { onPointerDown: start("move"), onPointerMove: move, onPointerUp: end, onPointerCancel: end } : {},
    corner: { onPointerDown: start("size"), onPointerMove: move, onPointerUp: end, onPointerCancel: end },
  };
}
