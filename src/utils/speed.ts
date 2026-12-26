// How fast this connection is right now, learned from what INChat downloads anyway: photos, and the app's own data.
import { isSlow } from "./frames";
import { chooseHeight, speedOf, type Sample, type VideoHeight } from "./videoChoice";

type Connection = { downlink?: number; effectiveType?: string; saveData?: boolean; addEventListener?: (type: "change", listener: () => void) => void };
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

const samples: Sample[] = [];
/** The size of each photo by its address; a download from the bucket does not tell the page how big it was. */
const sizes = new Map<string, number>();
/** Which copies the server has of each video: 0 is a still picture, 240, 480 and 720 are lighter videos. */
const copies = new Map<string, number[]>();
export function knowMedia(url: string, { sizeBytes, mimeType, copies: ready }: { sizeBytes: number; mimeType: string; copies?: number[] }) {
  if (ready) copies.set(url, ready);
  if (sizeBytes < 40_000 || !mimeType.startsWith("image/")) return;
  if (sizes.size > 600) sizes.clear();
  sizes.set(url, sizeBytes);
}
/** The address of the still picture of a video, or undefined while there is none. */
export const stillOf = (url: string) => copies.get(url)?.includes(0) ? withQuery(url, "h", 0) : undefined;

function learn(entry: PerformanceResourceTiming) {
  // The small copy of a photo (?w=) is not listed; the browser knows how big it was.
  const bytes = sizes.get(entry.name) ?? (/\/api\/bootstrap/.test(entry.name) ? entry.transferSize : /\/api\/media\/.*[?&]w=/.test(entry.name) ? entry.encodedBodySize : 0);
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

const onServer = (url: string) => /\/api\/media\//.test(url);
function withQuery(url: string, name: "h" | "w", value: number) {
  const address = new URL(url, window.location.origin);
  address.searchParams.set(name, String(value));
  return address.toString();
}
/**
 * The address of one copy of a video, or of the video itself while there is no such copy. Every address is loaded on its own,
 * so asking for a copy that is not there would load the same file a second time.
 */
export const videoCopy = (url: string, height: VideoHeight) => copies.get(url)?.includes(height) ? withQuery(url, "h", height) : url;

/** Files this device has just sent, by the id the server gave them: they are shown from here, not loaded back. */
const mine = new Map<string, string>();
const idOf = (url: string) => /\/api\/media\/([^/?]+)/.exec(url)?.[1] ?? "";
export function keepMine(id: string, local: string) {
  mine.set(id, local);
  if (mine.size <= 60) return;
  const [oldest, address] = mine.entries().next().value!;
  mine.delete(oldest);
  URL.revokeObjectURL(address);
}
/** The file on this device when it was sent from here, otherwise the address on the server. */
export const nearest = (url: string) => mine.get(idOf(url)) ?? url;

const photoWidths = [160, 480, 1080];
/** A photo for a place this many CSS pixels wide: a small copy for a small place (server/photos.mjs). */
export function photoCopy(url: string, width: number) {
  if (!url || !onServer(url)) return url;
  const here = mine.get(idOf(url));
  if (here) return here;
  // More than two and a half pixels for each one of the page cannot be told apart at arm's length.
  const pixels = width * Math.min(2.5, window.devicePixelRatio || 1);
  return withQuery(url, "w", photoWidths.find((size) => size >= pixels * 0.9) ?? 1080);
}
/** A video as it should be shown right now, for players that do not change while they play. */
export const fittingVideo = (url: string) => videoCopy(url, heightNow());
