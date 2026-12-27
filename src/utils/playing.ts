// Only one video plays: the one that shows the most. Everything waits while something lies over the page
// (a status, the create page, a call), and goes on where it stopped when that closes.
import { useEffect, useSyncExternalStore } from "react";

/** How much of a video must show before it may play. */
export const enough = 0.55;
/** A video that already plays keeps its place until another one shows clearly more. */
const lead = 0.1;

/** The video that should play now, from how much of each one shows. */
export function pickPlaying<T>(shares: Map<T, number>, current: T | null): T | null {
  let best: T | null = null;
  let most = 0;
  for (const [video, share] of shares) if (share >= enough && share > most) { best = video; most = share; }
  if (current !== null && (shares.get(current) ?? 0) >= enough && most - shares.get(current)! < lead) return current;
  return best;
}

type Player = Pick<HTMLVideoElement, "play" | "pause" | "paused">;
const shares = new Map<Player, number>();
const listeners = new Set<() => void>();
let current: Player | null = null;
let covers = 0;

function settle() {
  const next = covers ? null : pickPlaying(shares, current);
  if (current && current !== next) current.pause();
  current = next;
  if (next?.paused) void next.play().catch(() => undefined);
}

/** Tells how much of a video shows, 0 to 1. */
export function showsNow(video: Player, share: number) {
  shares.set(video, share);
  settle();
}
/** The video is gone from the page. */
export function leavesNow(video: Player) {
  shares.delete(video);
  video.pause();
  if (current === video) current = null;
  settle();
}

export const isCovered = () => covers > 0;
/** Something lies over the page until the returned function is called. */
export function coverPage() {
  let open = true;
  covers += 1;
  const tell = () => { settle(); listeners.forEach((listener) => listener()); };
  tell();
  return () => { if (!open) return; open = false; covers -= 1; tell(); };
}
export function useCover(on: boolean) {
  useEffect(() => on ? coverPage() : undefined, [on]);
}
export const useCovered = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, isCovered);
