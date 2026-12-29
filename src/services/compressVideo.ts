// Shrinks a video from a phone to a 720p picture before it goes up, on the device (WebCodecs, through mediabunny).
// A 30 second clip from a phone camera is 40 MB or more; at 720p it is about 10 MB, so it goes up four times faster.
// Anything that cannot be shrunk (no WebCodecs, a format the browser cannot read, an error) is sent as it was.

import { speedNow } from "../utils/speed";
import { t } from "../i18n";

const MiB = 1024 * 1024;
/**
 * How small a video is made before it goes up. `longSide`: 1280 is a 720p video held upright. `bitrate`: bits a second for a
 * 720 by 1280 picture; other sizes get the same bits for each pixel. A video below `leaveBelow` bytes, or thinner than
 * `leaveAt` bits a second, is sent as it is.
 */
const usual = { longSide: 1280, bitrate: 2_500_000, leaveBelow: 6 * MiB, leaveAt: 3_500_000 };
/** On a slow network (3G, a weak signal) a 480p picture that arrives is worth more than a 720p one that does not. */
const light = { longSide: 854, bitrate: 2_500_000, leaveBelow: 2 * MiB, leaveAt: 1_500_000 };
const plan = () => {
  const { effectiveType, saveData } = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection ?? {};
  return saveData || /2g|3g/.test(effectiveType ?? "") || (speedNow() ?? 10) < 1.5 ? light : usual;
};

/** Whether this browser can shrink videos at all. Safari before 16.4 and some Firefox versions cannot. */
export const canCompressVideo = () => typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined";

/** Whether this file is worth a try: a video of some size. */
export const worthCompressing = (file: File) => file.type.startsWith("video/") && file.size >= plan().leaveBelow && canCompressVideo();

/** The network's upload speed in bits a second, as well as the browser can tell. Half the download speed, or 8 Mbit/s when it does not say. */
function uploadGuess(): number {
  const down = speedNow();
  return Math.min(50, Math.max(0.5, down && down > 0 ? down / 2 : 8)) * 1_000_000;
}

/**
 * The same video at 720p, or `file` itself when it is small enough already, cannot be read here, would not get smaller,
 * or the device is too slow for shrinking it to save any time. `onProgress` gets 0 to 1.
 */
export async function compressVideo(file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<File> {
  if (!worthCompressing(file)) return file;
  const { longSide, bitrate: targetBitrate, leaveAt } = plan();
  const aborted = () => new DOMException(t("Cancelled."), "AbortError");
  if (signal?.aborted) throw aborted();
  let conversion: { cancel: () => Promise<void> } | null = null;
  const onAbort = () => { void conversion?.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: [mb.MP4, mb.QTFF, mb.WEBM, mb.MATROSKA] });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return file;
    const seconds = Math.max(1, await input.computeDuration());
    const sourceBitrate = (file.size * 8) / seconds;
    const long = Math.max(track.displayWidth, track.displayHeight);
    if (long <= longSide && sourceBitrate <= leaveAt) return file;

    const scale = long > longSide ? longSide / long : 1;
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    const width = even(track.displayWidth * scale), height = even(track.displayHeight * scale);
    const bitrate = Math.round(Math.min(targetBitrate * (width * height) / (720 * 1280), sourceBitrate * 0.8));
    const stats = await track.computePacketStats(120).catch(() => null);
    // Phones record at 30 or 60 frames a second, some at 120 or 240 for slow motion. 30 is plenty on a small screen.
    const frameRate = Math.min(30, Math.max(12, Math.round(stats?.averagePacketRate ?? 30)));

    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const started = await mb.Conversion.init({ input, output, video: { width, height, fit: "contain", bitrate, frameRate, codec: "avc" } });
    if (!started.isValid) return file;
    conversion = started;
    if (signal?.aborted) throw aborted();

    // A slow device (software encoding, an old phone) may need longer to shrink the video than the upload saves: then send it as it is.
    const expected = seconds * (bitrate + 128_000);
    const saved = Math.max(0, file.size * 8 - expected) / uploadGuess();
    const began = performance.now();
    let gaveUp = false;
    let shown = -1;
    started.onProgress = (fraction) => {
      // One event for every frame is far more than a ring can show: half a percent at a time is smooth enough.
      if (fraction - shown >= 0.005) { shown = fraction; onProgress?.(Math.min(0.99, fraction)); }
      const spent = (performance.now() - began) / 1000;
      if (!gaveUp && fraction > 0.04 && spent > 3 && spent / fraction > saved + 10) {
        gaveUp = true;
        void started.cancel().catch(() => undefined);
      }
    };
    await started.execute();
    if (signal?.aborted) throw aborted();
    if (gaveUp) return file;
    const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    // Only worth sending when it is clearly smaller.
    if (!buffer || buffer.byteLength < 2048 || buffer.byteLength > file.size * 0.85) return file;
    onProgress?.(1);
    const base = file.name.replace(/\.[a-z0-9]{1,5}$/i, "") || "video";
    return new File([buffer], `${base}.mp4`, { type: "video/mp4", lastModified: file.lastModified });
  } catch (error) {
    if (signal?.aborted) throw aborted();
    return file;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}
