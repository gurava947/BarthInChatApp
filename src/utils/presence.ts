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
