// Live location: how long it may last, how its end is told, and when a new place is worth sending.
export const liveChoices = [15, 60, 480, 1440] as const;
/** The server allows the same (server.mjs). */
export const longestLive = 7 * 1440;

export const lengthText = (minutes: number) => minutes === 1440 ? "1 day" : minutes % 60 === 0 ? `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}` : `${minutes} min`;

/** Whole minutes from now until the chosen time, or null when that is past or too far away. */
export function minutesUntil(until: number, now = Date.now()) {
  const minutes = Math.ceil((until - now) / 60_000);
  return Number.isFinite(minutes) && minutes >= 1 && minutes <= longestLive ? minutes : null;
}

/** "2 h 5 min left" */
export function timeLeft(expiresAt: string, now = Date.now()) {
  const minutes = Math.max(1, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60), rest = minutes % 60;
  if (days) return `${days} d${hours ? ` ${hours} h` : ""} left`;
  if (hours) return `${hours} h${rest ? ` ${rest} min` : ""} left`;
  return `${rest} min left`;
}

type Sent = { latitude: number; longitude: number; at: number };
/** A place is sent when the person has moved, less often when hours are left, and every five minutes when they stand still. */
export function worthSending(last: Sent | null, next: Sent, expiresAt: string) {
  if (!last) return true;
  const waited = next.at - last.at;
  const left = Date.parse(expiresAt) - next.at;
  if (waited < (left > 3_600_000 ? 20_000 : left > 900_000 ? 10_000 : 4000)) return false;
  const north = (next.latitude - last.latitude) * 111_320;
  const east = (next.longitude - last.longitude) * 111_320 * Math.cos(next.latitude * Math.PI / 180);
  return Math.hypot(north, east) >= 8 || waited >= 300_000;
}
