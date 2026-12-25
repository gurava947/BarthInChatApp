// Which copy of a video fits this phone and this network. On its own, so that it can be tested.
export const heights = [240, 480, 720] as const;
export type VideoHeight = typeof heights[number];
export type Network = {
  /** Megabits a second, measured; undefined while nothing has been measured yet. */
  speed?: number;
  /** What the browser calls the connection: "slow-2g", "2g", "3g" or "4g" (which also covers 5G and Wi-Fi). */
  kind?: string;
  /** Data saving is on in the phone or the browser. */
  saving?: boolean;
};
export type Device = { /** The short side of the screen in real pixels. */ screen: number; slow: boolean };

/** What each copy needs to play without a stop, with room to spare. */
const needs: Record<VideoHeight, number> = { 240: 0, 480: 1.6, 720: 4.2 };

export function chooseHeight({ speed, kind, saving }: Network, { screen, slow }: Device): VideoHeight {
  if (kind === "slow-2g" || kind === "2g") return 240;
  // Before anything is measured: a picture that is fine on every screen and starts quickly on every network but the slowest.
  let best: VideoHeight = speed === undefined ? kind === "3g" ? 240 : 480 : 240;
  if (speed !== undefined) for (const height of heights) if (speed >= needs[height]) best = height;
  // The browser's word for a slow network counts for more than one quick moment on it.
  if (kind === "3g" && best === 720) best = 480;
  // A small screen, a phone that falls behind, or saved data: nothing is gained by the largest copy.
  if ((slow || saving || screen < 640) && best === 720) best = 480;
  return best;
}
export const lighter = (height: VideoHeight): VideoHeight | null => height === 720 ? 480 : height === 480 ? 240 : null;

export type Sample = { bits: number; ms: number };
/** The speed of the last few downloads: the middle one, each counting by its size, so that one odd download does not decide. */
export function speedOf(samples: readonly Sample[]): number | undefined {
  if (!samples.length) return undefined;
  const sorted = samples.map(({ bits, ms }) => ({ mbps: bits / ms / 1000, bits })).sort((one, two) => one.mbps - two.mbps);
  let left = sorted.reduce((sum, item) => sum + item.bits, 0) / 2;
  for (const item of sorted) { left -= item.bits; if (left <= 0) return item.mbps; }
  return sorted[sorted.length - 1].mbps;
}
