// Deletes that wait for their undo time. Each has its own bar and its own clock, so a second delete takes nothing from
// the first.
export type Waiting<T> = T & { key: number; left: number; undo: () => void };

/**
 * Gives the function that waits. It resolves true when the item's Undo is tapped, and false when its time is up.
 * `show` is told every item that is still waiting, the oldest first.
 */
export function undoQueue<T extends object>(show: (waiting: Waiting<T>[]) => void) {
  let waiting: Waiting<T>[] = [];
  let made = 0;
  const change = (next: Waiting<T>[]) => { waiting = next; show(next); };
  return (item: T, seconds: number) => new Promise<boolean>((resolve) => {
    if (!seconds) { resolve(false); return; }
    const key = ++made;
    let left = seconds;
    let done = false;
    const finish = (undone: boolean) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      change(waiting.filter((one) => one.key !== key));
      resolve(undone);
    };
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) finish(false);
      else change(waiting.map((one) => one.key === key ? { ...one, left } : one));
    }, 1000);
    change([...waiting, { ...item, key, left, undo: () => finish(true) }]);
  });
}
