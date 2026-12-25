// Structural sharing. The server answers every change with fresh copies of everything; this gives back the old object
// wherever nothing changed, so a memoized row can tell by one comparison that it need not be drawn again.
// Lists are matched by id through a Map, so the work is O(n) however far an item moved.

const idOf = (item: unknown) => {
  if (typeof item !== "object" || item === null) return undefined;
  const { id } = item as { id?: unknown };
  return typeof id === "string" || typeof id === "number" ? id : undefined;
};
const isPlain = (value: object) => { const proto = Object.getPrototypeOf(value) as unknown; return proto === Object.prototype || proto === null; };

/** `after`, with every part that equals its part of `before` taken from `before`. All equal: `before` itself. */
export function keepSame<T>(before: T | null | undefined, after: T): T {
  if (Object.is(before, after)) return after;
  if (typeof before !== "object" || before === null || typeof after !== "object" || after === null) return after;
  if (Array.isArray(after)) {
    if (!Array.isArray(before)) return after;
    const old = before as unknown[];
    const byId = new Map<string | number, unknown>();
    for (const item of old) { const id = idOf(item); if (id !== undefined) byId.set(id, item); }
    let same = old.length === after.length;
    const next = (after as unknown[]).map((item, index) => {
      const id = idOf(item);
      const kept = keepSame(id === undefined ? old[index] : byId.get(id), item);
      if (kept !== old[index]) same = false;
      return kept;
    });
    return (same ? before : next) as T;
  }
  if (Array.isArray(before) || !isPlain(before) || !isPlain(after)) return after;
  const old = before as Record<string, unknown>;
  const fresh = after as Record<string, unknown>;
  const keys = Object.keys(fresh);
  let same = keys.length === Object.keys(old).length;
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    next[key] = keepSame(old[key], fresh[key]);
    if (next[key] !== old[key] || !(key in old)) same = false;
  }
  return (same ? before : next) as T;
}

type Item = { id: number };
/**
 * A refresh brings the newest page of a chat only. Older pages the person has scrolled to stay in front of it, so the
 * chat does not jump.
 */
export function keepOlder<T extends Item>(before: readonly T[], after: readonly T[], more: boolean): T[] {
  const first = after[0]?.id;
  if (!more || first === undefined) return after as T[];
  const older = before.filter((message) => message.id > 0 && message.id < first);
  // Only when the pages touch: otherwise there would be a gap in the middle of the chat.
  const touches = older.length > 0 && before.some((message) => message.id === first);
  return touches ? [...older, ...after] : after as T[];
}
