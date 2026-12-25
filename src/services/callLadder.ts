// How much a call sends. The connection is read every two seconds; when it struggles the call steps down at once, and when
// it has been fine for a while it steps up one rung at a time. Sound always comes before the picture.
export type Rung = { height: number; fps: number; video: number; audio: number };
/** From a weak 2G/3G signal to good Wi-Fi or 5G. Bits a second. */
export const ladder: readonly Rung[] = [
  { height: 180, fps: 12, video: 110_000, audio: 20_000 },
  { height: 240, fps: 15, video: 220_000, audio: 24_000 },
  { height: 360, fps: 24, video: 450_000, audio: 32_000 },
  { height: 480, fps: 30, video: 900_000, audio: 40_000 },
  { height: 720, fps: 30, video: 1_700_000, audio: 48_000 },
  { height: 720, fps: 30, video: 2_600_000, audio: 64_000 },
];
/** Where a call starts: a clear small picture on nearly every connection, and better within seconds on a good one. */
export const firstRung = 2;
/** With "Use less data" on, it never climbs past this. */
export const savingRung = 1;

/** `loss`: share of packets lost (0 to 1). `rtt`: there and back in milliseconds. `room`: what the browser thinks fits, in bits a second. */
export type Reading = { loss: number; rtt: number; room?: number; busy?: boolean };
export type Place = { rung: number; good: number };

export function nextPlace({ rung, good }: Place, { loss, rtt, room, busy }: Reading, top = ladder.length - 1): Place {
  if (rung > top) return { rung: top, good: 0 };
  const here = ladder[rung];
  if (loss > 0.2 || (room !== undefined && room < here.video * 0.45)) return { rung: Math.max(0, rung - 2), good: 0 };
  if (loss > 0.07 || rtt > 650 || busy || (room !== undefined && room < here.video * 0.8)) return { rung: Math.max(0, rung - 1), good: 0 };
  if (rung === top) return { rung, good: 0 };
  // Fine means little loss, a quick answer, and room for the next step with something to spare.
  const fine = loss < 0.025 && rtt < 400 && (room === undefined || room > ladder[rung + 1].video * 1.2);
  if (!fine) return { rung, good: 0 };
  // The lower rungs are left quickly; near the top it waits longer, so the picture does not go up and down.
  return good + 1 >= (rung < 3 ? 2 : 5) ? { rung: rung + 1, good: 0 } : { rung, good: good + 1 };
}
