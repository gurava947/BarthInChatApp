// When a call that is going on ends because someone went away. The sound and picture go straight from phone to phone, so a
// page that misses a few check-ins, or another tab of the same account that closes, must not cut them.
// The two phones look for each other for two minutes after the network went (src/services/callPath.ts); this is no shorter.
export const awayGraceMs = 120_000;
/** A caller who is gone while it still rings. */
export const ringingGraceMs = 45_000;

/**
 * Looks at one call. `away` holds since when each side cannot be seen: { [userId]: time }.
 * Gives back what to keep in it, and whether someone has been away for too long.
 */
export function lookAtCall({ callerId, recipientId, status, away }, isOnline, now) {
  const next = {};
  // While it rings only the caller has to be there; the other phone may still be waking up.
  for (const id of status === "ringing" ? [callerId] : [callerId, recipientId]) {
    if (!isOnline(id)) next[id] = away?.[id] ?? now;
  }
  const same = JSON.stringify(next) === JSON.stringify(away ?? {});
  const grace = status === "ringing" ? ringingGraceMs : awayGraceMs;
  return { away: next, same, over: Object.values(next).some((since) => now - since >= grace) };
}
