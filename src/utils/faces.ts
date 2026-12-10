// Everyone's profile photo, in one place, so any part of the app can show it.
import { useSyncExternalStore } from "react";

let photos = new Map<string, string>();
const listeners = new Set<() => void>();

export function setFaces(people: Iterable<{ id: string; avatarUrl?: string | null }>) {
  const next = new Map<string, string>();
  for (const { id, avatarUrl } of people) if (avatarUrl) next.set(id, avatarUrl);
  if (next.size === photos.size && [...next].every(([id, url]) => photos.get(id) === url)) return;
  photos = next;
  listeners.forEach((listener) => listener());
}

export function useFace(id: string) {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => photos.get(id) ?? "");
}
