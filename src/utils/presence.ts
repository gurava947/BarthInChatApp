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

/** The words as they are, with `{count}` filled. */
const inEnglish = (text: string, values?: Record<string, number>) => text.replace("{count}", String(values?.count));

/** `say` is the app's `t`. This file does not import it, so the tests can load it. */
export function formatLastActive(value: string | null | undefined, now = Date.now(), say = inEnglish) {
  if (!value) return say("Offline");
  const lastSeen = Date.parse(value);
  if (!Number.isFinite(lastSeen)) return say("Offline");

  const elapsedMinutes = Math.floor(Math.max(0, now - lastSeen) / 60_000);
  if (elapsedMinutes < 1) return say("Active just now");
  if (elapsedMinutes < 60) return say(elapsedMinutes === 1 ? "Active {count} minute ago" : "Active {count} minutes ago", { count: elapsedMinutes });

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return say(elapsedHours === 1 ? "Active {count} hour ago" : "Active {count} hours ago", { count: elapsedHours });

  const elapsedDays = Math.floor(elapsedHours / 24);
  return say(elapsedDays === 1 ? "Active {count} day ago" : "Active {count} days ago", { count: elapsedDays });
}
