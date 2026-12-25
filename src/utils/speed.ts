// How fast this connection is right now, learned from what INChat downloads anyway: photos, and the app's own data.
import { isSlow } from "./frames";
import { chooseHeight, speedOf, type Sample, type VideoHeight } from "./videoChoice";

type Connection = { downlink?: number; effectiveType?: string; saveData?: boolean; addEventListener?: (type: "change", listener: () => void) => void };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

const samples: Sample[] = [];
/** The size of each photo by its address; a download from the bucket does not tell the page how big it was. */
const sizes = new Map<string, number>();
/** Videos that have a still picture on the server. */
const stills = new Set<string>();
export function knowMedia(url: string, { sizeBytes, mimeType, still }: { sizeBytes: number; mimeType: string; still?: boolean }) {
  if (still) stills.add(url);
  if (sizeBytes < 40_000 || !mimeType.startsWith("image/")) return;
  if (sizes.size > 600) sizes.clear();
  sizes.set(url, sizeBytes);
}
/** The address of the still picture of a video, or undefined while there is none. */
export const stillOf = (url: string) => stills.has(url) ? videoCopy(url, 0) : undefined;

function learn(entry: PerformanceResourceTiming) {
  const bytes = sizes.get(entry.name) ?? (/\/api\/bootstrap/.test(entry.name) ? entry.transferSize : 0);
  // The time to the first byte is the server thinking; without it (another origin) the whole time counts.
  const from = entry.responseStart || entry.startTime;
  const ms = entry.responseEnd - from;
  // Too quick or too small says nothing about the network: it came from this device, or was over before the speed built up.
  if (bytes < 25_000 || ms < 25 || entry.duration < 40) return;
  samples.push({ bits: bytes * 8, ms });
  if (samples.length > 8) samples.shift();
}
if (typeof PerformanceObserver !== "undefined") {
  try { new PerformanceObserver((list) => (list.getEntries() as PerformanceResourceTiming[]).forEach(learn)).observe({ type: "resource", buffered: true }); } catch { /* not measured here */ }
}
// Another network (Wi-Fi left, mobile data on): what was measured on the last one no longer counts.
connection()?.addEventListener?.("change", () => { samples.length = 0; });
window.addEventListener("online", () => { samples.length = 0; });

export function speedNow(): number | undefined {
  const measured = speedOf(samples);
  const said = connection()?.downlink;
  // Browsers round their own figure and stop at 10; it helps until something has been measured.
  if (measured === undefined) return said && said > 0 ? said : undefined;
  return said && samples.length < 3 ? Math.min(measured, Math.max(said, measured * 0.6)) : measured;
}

/** A video that keeps stopping knows better than any figure: for a while nothing larger is asked for. */
let ceiling: { height: VideoHeight; until: number } | null = null;
export function videoStalled(height: VideoHeight) { ceiling = { height, until: Date.now() + 3 * 60_000 }; }

export function heightNow(): VideoHeight {
  const best = chooseHeight(
    { speed: speedNow(), kind: connection()?.effectiveType, saving: connection()?.saveData },
    { screen: Math.min(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1), slow: isSlow() || ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 2 },
  );
  return ceiling && ceiling.until > Date.now() && ceiling.height < best ? ceiling.height : best;
}

/** The address of one copy of a video. Files that are still on this device (blob:) have only themselves. */
export function videoCopy(url: string, height: VideoHeight | 0) {
  if (!/\/api\/media\//.test(url)) return url;
  const address = new URL(url, window.location.origin);
  address.searchParams.set("h", String(height));
  return address.toString();
}
/** A video as it should be shown right now, for players that do not change while they play. */
export const fittingVideo = (url: string) => videoCopy(url, heightNow());
