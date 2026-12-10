// A small window that can be dragged anywhere, snaps to the nearest side when let go, and can be resized by its corner.
import { useEffect, useRef, useState, type PointerEvent } from "react";

type Spot = { x: number; y: number; width: number };
const margin = 10;
const storageKey = "inchat-call-window";
const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

function savedSpot(): Spot | null {
  try { return JSON.parse(localStorage.getItem(storageKey) ?? "null") as Spot | null; } catch { return null; }
}

/** `ratio` is height ÷ width of the window, so it keeps its shape while being resized. */
export function useFloating(active: boolean, ratio: number, size: { start: number; least: number; most: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>(() => savedSpot() ?? { x: 100_000, y: 84, width: size.start });
  const [moving, setMoving] = useState(false);
  const grip = useRef<{ kind: "move" | "size"; startX: number; startY: number; from: Spot; moved: boolean } | null>(null);

  const fit = (next: Spot, snap = false): Spot => {
    const width = within(next.width, size.least, Math.min(size.most, window.innerWidth - margin * 2));
    const height = width * ratio;
    const right = window.innerWidth - width - margin;
    let x = within(next.x, margin, right);
    if (snap) x = x + width / 2 < window.innerWidth / 2 ? margin : right;
    return { width, x, y: within(next.y, margin, window.innerHeight - height - margin) };
  };
  useEffect(() => {
    if (!active) return;
    const refit = () => setSpot((current) => fit(current, true));
    refit();
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [active, ratio]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (kind: "move" | "size") => (event: PointerEvent<HTMLElement>) => {
    if (!active || event.button > 0) return;
    if (kind === "move" && event.target instanceof Element && event.target.closest("button, .float-corner")) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { kind, startX: event.clientX, startY: event.clientY, from: fit(spot), moved: false };
    setMoving(true);
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const held = grip.current;
    if (!held) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (!held.moved && Math.hypot(dx, dy) < 5) return;
    held.moved = true;
    setSpot(held.kind === "move" ? fit({ ...held.from, x: held.from.x + dx, y: held.from.y + dy }) : fit({ ...held.from, width: held.from.width + Math.max(dx, dy / ratio) }));
  };
  const end = (event: PointerEvent<HTMLElement>) => {
    const held = grip.current;
    if (!held) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    grip.current = null;
    setMoving(false);
    if (held.moved) setSpot((current) => {
      const next = fit(current, true);
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  };

  const shown = active ? fit(spot) : spot;
  return {
    box,
    moving,
    style: active ? { left: shown.x, top: shown.y, width: shown.width, height: Math.round(shown.width * ratio) } : undefined,
    drag: active ? { onPointerDown: start("move"), onPointerMove: move, onPointerUp: end, onPointerCancel: end } : {},
    corner: { onPointerDown: start("size"), onPointerMove: move, onPointerUp: end, onPointerCancel: end },
  };
}
