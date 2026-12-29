// When a call looks for another way between the two phones, and when it stops looking. A lift, a tunnel or a change from
// Wi-Fi to mobile data takes the way they had; the call is kept, and both phones go on trying until there is a new one.

/** Milliseconds without a way after which the call is over. Two people who have talked are given longer than a call that never got through. */
export const giveUpAfter = (talked: boolean) => (talked ? 120_000 : 45_000);
/** A short gap mends itself. */
const patience = 1500;
/** Between two tries: long enough for the answer to come back on a slow line. The first connection has more to do. */
const between = (talked: boolean) => (talked ? 4000 : 8000);

type Work = {
  /** Tries once. */
  seek: () => unknown;
  giveUp: () => void;
  /** Whether the two were ever connected. */
  talked: () => boolean;
};
type Timer = ReturnType<typeof setTimeout>;

export function keepPath({ seek, giveUp, talked }: Work) {
  let next: Timer | undefined;
  let nextAt = Infinity;
  let end: Timer | undefined;
  let missing = false;
  let lastTry = -Infinity;
  const plan = (wait: number) => {
    const at = Date.now() + wait;
    // One try is planned at a time, and the sooner one counts.
    if (at >= nextAt) return;
    clearTimeout(next);
    nextAt = at;
    next = setTimeout(() => {
      nextAt = Infinity;
      lastTry = Date.now();
      if (missing) plan(between(talked()));
      void seek();
    }, wait);
  };
  const miss = (wait: number) => {
    missing = true;
    end ??= setTimeout(() => { rest(); giveUp(); }, giveUpAfter(talked()));
    plan(wait);
  };
  const rest = () => { clearTimeout(next); clearTimeout(end); nextAt = Infinity; next = end = undefined; missing = false; };
  return {
    /** There is no way now. `failed`: the browser has given it up; otherwise it may still come back. */
    lost(failed: boolean) { miss(failed ? Math.max(0, lastTry + patience - Date.now()) : patience); },
    /** The first offer was sent. If it, or its answer, gets lost, nothing else would say so. */
    expect() { miss(between(talked())); },
    /** The other phone asks. An offer that is out already gets time for its answer: a new one each time would make every answer too late. */
    asked() { plan(Math.max(0, lastTry + between(talked()) - Date.now())); },
    /** The network changed or came back: try now, also while the old way still works. */
    hurry() { plan(Math.max(0, lastTry + patience - Date.now())); },
    found: rest,
    stop: rest,
  };
}
