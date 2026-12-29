// How much a call sends. The connection is read every two seconds; when it struggles the call steps down at once, and when
// it has been fine for a while it steps up one rung at a time. Sound always comes before the picture: on a line that is too
// weak for the smallest picture, the picture stops and the voice goes on.
export type Rung = { height: number; fps: number; video: number; audio: number };
/** From a line that carries a voice only to good Wi-Fi, 5G or 4G. Bits a second. */
export const ladder: readonly Rung[] = [
  { height: 180, fps: 10, video: 0, audio: 16_000 },
  { height: 180, fps: 12, video: 110_000, audio: 20_000 },
  { height: 240, fps: 15, video: 220_000, audio: 24_000 },
  { height: 360, fps: 24, video: 450_000, audio: 32_000 },
  { height: 480, fps: 30, video: 900_000, audio: 40_000 },
  { height: 720, fps: 30, video: 1_700_000, audio: 48_000 },
  { height: 720, fps: 30, video: 2_600_000, audio: 64_000 },
  { height: 1080, fps: 30, video: 4_500_000, audio: 96_000 },
];
/** The voice alone. */
export const soundOnly = 0;
/** Where a call starts: a clear small picture on nearly every connection, and better within seconds on a good one. */
export const firstRung = 3;
/** A phone that is not fast stops at 720p: full HD would make it warm and slow. */
export const lightRung = ladder.length - 2;
/** With "Use less data" on, it never climbs past this. */
export const savingRung = 2;

/**
 * `loss`: share of packets lost (0 to 1). `rtt`: there and back in milliseconds, and `base` the least it has lately been: over
 * a relay far away it is always long, and that says nothing about the line. `room`: what the browser thinks fits, in bits a second.
 */
export type Reading = { loss: number; rtt: number; base?: number; room?: number; busy?: boolean };
/**
 * `good`: how many good looks in a row; below zero while a step that failed is left alone. `falls`: how often it had to step
 * down. `poor`: how many looks in a row were too bad for even the smallest picture.
 */
export type Place = { rung: number; good: number; falls?: number; poor?: number };

/** `voice`: a call without a picture, which needs far less room. */
export function nextPlace(place: Place, { loss, rtt, base = 0, room, busy }: Reading, top = ladder.length - 1, voice = false): Place {
  const { rung, good, falls = 0, poor = 0 } = place;
  if (rung > top) return { rung: top, good: 0, falls };
  const here = ladder[rung];
  // A voice is sent with a spare copy of itself (callQuality.ts), so it takes twice its rate.
  const need = voice ? here.audio * 2 : here.video;
  const late = rtt - Math.min(base, 500);
  // A step that was too much is left alone for ten seconds, then twenty, then forty: the picture must not swing up and down.
  const rest = -5 * 2 ** Math.min(falls, 4);
  const down = (steps: number): Place => {
    if (rung > soundOnly + 1) return { rung: Math.max(soundOnly + 1, rung - steps), good: rest, falls: falls + 1 };
    // The picture is only taken away when the line stays this bad for six seconds.
    if (rung === soundOnly || poor + 1 < 3) return { rung, good: Math.min(good, 0), falls, poor: poor + 1 };
    return { rung: soundOnly, good: rest, falls: falls + 1 };
  };
  if (loss > 0.2 || (room !== undefined && room < need * 0.45)) return down(2);
  if (loss > 0.07 || late > 650 || (busy && rung > soundOnly + 1) || (room !== undefined && room < need * 0.8)) return down(1);
  if (rung === top) return { rung, good: 0, falls };
  // Fine means little loss, a quick answer, and a line that carries all of what is sent now. Browsers never report much more
  // room than a call may use, so there is no figure that promises the next step: it is tried, and taken back if it was too much.
  const fine = loss < 0.025 && late < 400 && !busy && (room === undefined || room >= need);
  if (!fine) return { rung, good: Math.min(good, 0), falls };
  // On a line that never failed every step takes four seconds; once a step was too much, the higher ones wait longer.
  const looks = rung === soundOnly ? 3 : falls && rung > 3 ? 5 : 2;
  return good + 1 >= looks ? { rung: rung + 1, good: 0, falls } : { rung, good: good + 1, falls };
}
