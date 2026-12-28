import type { BootstrapData } from "../types";

export interface Presence {
  id: string;
  online: boolean;
  lastSeenAt: string | null;
}

/** Puts the latest news of who is online into what is on the screen. Whoever has no news stays the same object, and is not drawn again. */
export function withPresence(data: BootstrapData, people: Presence[]): BootstrapData {
  const news = new Map(people.map((person) => [person.id, person]));
  const update = <T extends { id: string; online?: boolean; lastSeenAt?: string | null }>(list: T[]): T[] => {
    let changed = false;
    const next = list.map((item) => {
      const now = news.get(item.id);
      if (!now || (now.online === Boolean(item.online) && (now.lastSeenAt ?? null) === (item.lastSeenAt ?? null))) return item;
      changed = true;
      return { ...item, online: now.online, lastSeenAt: now.lastSeenAt };
    });
    return changed ? next : list;
  };
  const chats = update(data.chats);
  const directory = update(data.directory);
  return chats === data.chats && directory === data.directory ? data : { ...data, chats, directory };
}

export function formatLastActive(value: string | null | undefined, now = Date.now()) {
  if (!value) return "Offline";
  const lastSeen = Date.parse(value);
  if (!Number.isFinite(lastSeen)) return "Offline";

  const elapsedMinutes = Math.floor(Math.max(0, now - lastSeen) / 60_000);
  if (elapsedMinutes < 1) return "Active just now";
  if (elapsedMinutes < 60) return `Active ${elapsedMinutes} ${elapsedMinutes === 1 ? "minute" : "minutes"} ago`;

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `Active ${elapsedHours} ${elapsedHours === 1 ? "hour" : "hours"} ago`;

  const elapsedDays = Math.floor(elapsedHours / 24);
  return `Active ${elapsedDays} ${elapsedDays === 1 ? "day" : "days"} ago`;
}
