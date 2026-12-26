// Lighter copies of a video, made by the phone that sent it, for a server that cannot make them itself (a Vercel function has no
// ffmpeg; see server/renditions.mjs). It starts a while after the video has arrived and does one thing at a time, so nobody
// waits for it: one picture for grids, then 480p and 240p for slow networks. If the app is closed meanwhile, the original is sent.
import type { MediaFile } from "../types";
import { speedNow } from "../utils/speed";

type Put = (mediaId: string, height: number, body: Blob) => Promise<unknown>;
/** Short side, bits a second for the picture and frames a second, as on the server. */
const sizes = [{ height: 480, video: 850_000, least: 380_000, fps: 30 }, { height: 240, video: 260_000, least: 140_000, fps: 24 }] as const;
/** The sound is taken over as it is: not every phone can encode it, and 128 kbit/s is what phones record. */
const sound = 128_000;
/** One request to a function carries 4 MB at most. */
const most = 3.9 * 1024 * 1024;

let line: Promise<unknown> = Promise.resolve();
export function makeLighterCopies(media: MediaFile, file: File, put: Put) {
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined" || file.size < 500 * 1024) return;
  line = line.then(() => new Promise((resolve) => setTimeout(resolve, 5000))).then(() => make(media, file, put)).catch(() => undefined);
}

async function make(media: MediaFile, file: File, put: Put) {
  const mb = await import("mediabunny");
  const open = () => new mb.Input({ source: new mb.BlobSource(file), formats: [mb.MP4, mb.QTFF, mb.WEBM, mb.MATROSKA] });
  const input = open();
  const track = await input.getPrimaryVideoTrack();
  if (!track || !(await track.canDecode())) return;
  const seconds = Math.max(1, await input.computeDuration());
  const short = Math.min(track.displayWidth, track.displayHeight);
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  const fitting = (height: number) => {
    const scale = Math.min(1, height / short);
    return { width: even(track.displayWidth * scale), height: even(track.displayHeight * scale), fit: "contain" as const };
  };

  const found = await new mb.CanvasSink(track, fitting(480)).getCanvas((await track.getFirstTimestamp()) + Math.min(0.4, seconds / 3));
  if (found) {
    const canvas = found.canvas;
    const picture = "convertToBlob" in canvas ? await canvas.convertToBlob({ type: "image/jpeg", quality: 0.78 })
      : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.78));
    if (picture) await put(media.id, 0, picture);
  }

  // On a slow line the copies would stand in the way of everything else.
  if ((speedNow() ?? 10) < 1.5) return;
  for (const { height, video, least, fps } of sizes) {
    const bitrate = Math.min(video, Math.floor(most * 8 * 0.94 / seconds) - sound);
    if (height > short - 40 || bitrate < least || file.size * 8 / seconds < (bitrate + sound) * 1.25) continue;
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const work = await mb.Conversion.init({ input: open(), output, video: { ...fitting(height), bitrate, frameRate: fps, codec: "avc" } });
    // Without its sound a copy is worse than none.
    if (!work.isValid || work.discardedTracks.length) continue;
    await work.execute();
    const bytes = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (bytes && bytes.byteLength < Math.min(most, file.size * 0.8)) await put(media.id, height, new Blob([bytes], { type: "video/mp4" }));
  }
}
