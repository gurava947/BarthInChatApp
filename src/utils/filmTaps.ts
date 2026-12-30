/** A second tap within this time belongs to the first one. */
export const doubleTap = 280;
/** After a skip, more taps on the same side go on skipping for this long. */
const goesOn = 650;

export type TapMeaning = "toggle" | "wait" | "back" | "forward";
/**
 * What a tap on a film means, from where it was across the film (0 to 1) and when. "toggle": play or pause now. "wait": on
 * a side, where a second tap may follow; without one it plays or pauses too. "back" and "forward": skip ten seconds.
 */
export function filmTaps() {
  let last = { side: "", at: -Infinity, skipping: false };
  return { tap(across: number, now: number): TapMeaning {
    const side = across < 0.33 ? "back" : across > 0.67 ? "forward" : "";
    const again = side !== "" && side === last.side && now - last.at < (last.skipping ? goesOn : doubleTap);
    last = { side, at: now, skipping: again };
    return side === "" ? "toggle" : again ? side : "wait";
  } };
}
