/** One, two, four … up to thirty seconds. */
const usual = [1000, 2000, 4000, 8000, 15_000, 30_000];

/**
 * Work that must succeed in the end and that nobody should hear about: it is tried again after longer and longer pauses.
 * `now` does it at once (once more after a turn that is already running), `later` after the next pause, `hurry` ends a
 * pause, `done` says that it worked another way.
 */
export function keepTrying(work: () => Promise<unknown>, pauses: readonly number[] = usual) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let running = false;
  let again = false;
  let over = false;
  const done = () => { clearTimeout(timer); timer = undefined; tries = 0; };
  const later = () => {
    if (over || timer !== undefined || running) return;
    timer = setTimeout(() => { timer = undefined; void now(); }, pauses[Math.min(tries, pauses.length - 1)]);
    tries += 1;
  };
  const now = async () => {
    if (over) return;
    if (running) { again = true; return; }
    clearTimeout(timer);
    timer = undefined;
    running = true;
    let worked = true;
    try { await work(); } catch { worked = false; }
    running = false;
    if (over) return;
    if (again) { again = false; void now(); return; }
    if (worked) done(); else later();
  };
  return { now: () => void now(), later, done, hurry: () => { if (timer !== undefined) void now(); }, stop: () => { over = true; clearTimeout(timer); timer = undefined; } };
}
