// Applies a filter, a playback speed and/or a sound track to a recorded video, in the browser.
// The video is played once into a canvas and recorded again, so it takes as long as the result plays.
import { t } from "../../i18n";

export const filters = [
  { id: "normal", label: "Normal", css: "none" },
  { id: "warm", label: "Warm", css: "sepia(.28) saturate(1.35) brightness(1.04)" },
  { id: "cool", label: "Cool", css: "hue-rotate(-12deg) saturate(1.1) brightness(1.03)" },
  { id: "vivid", label: "Vivid", css: "saturate(1.65) contrast(1.1)" },
  { id: "soft", label: "Touch up", css: "brightness(1.08) contrast(.94) saturate(1.08)" },
  { id: "fade", label: "Fade", css: "contrast(.82) brightness(1.1) saturate(.8)" },
  { id: "mono", label: "Mono", css: "grayscale(1) contrast(1.08)" },
  { id: "night", label: "Night", css: "brightness(1.28) contrast(1.06)" },
] as const;
export type FilterId = (typeof filters)[number]["id"];
export const filterCss = (id: FilterId) => filters.find((filter) => filter.id === id)?.css ?? "none";

/** MP4 plays everywhere, so it is used when the browser can record it. */
export function recorderType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  return ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    .find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function videoFile(blob: Blob): File {
  const mp4 = blob.type.includes("mp4");
  return new File([blob], `inchat-${Date.now()}.${mp4 ? "mp4" : "webm"}`, { type: mp4 ? "video/mp4" : "video/webm" });
}

export async function renderPhoto(file: Blob, filter: FilterId): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("This browser cannot edit photos."));
  context.filter = filterCss(filter);
  context.drawImage(bitmap, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error(t("This photo could not be prepared."));
  return new File([blob], `inchat-${Date.now()}.jpg`, { type: "image/jpeg" });
}

export async function renderVideo(source: Blob, options: { filter: FilterId; speed: number; audioUrl?: string }, onProgress: (fraction: number) => void): Promise<File> {
  const type = recorderType();
  if (!type) throw new Error(t("This browser cannot edit videos."));
  const url = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.preload = "auto";
  const context = new AudioContext();
  let music: HTMLAudioElement | null = null;
  let song = "";
  let follow: (() => void) | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error(t("This video could not be opened.")));
    });
    // A fresh recording does not know its own length until it has been read to the end.
    if (!Number.isFinite(video.duration)) {
      await new Promise<void>((resolve) => {
        video.ontimeupdate = () => { if (Number.isFinite(video.duration)) { video.ontimeupdate = null; resolve(); } };
        video.currentTime = 1e7;
        window.setTimeout(resolve, 3000);
      });
      video.currentTime = 0;
      await new Promise<void>((resolve) => { video.onseeked = () => resolve(); window.setTimeout(resolve, 1500); });
    }
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((video.videoWidth * scale) / 2) * 2 || 720;
    canvas.height = Math.round((video.videoHeight * scale) / 2) * 2 || 1280;
    const draw = canvas.getContext("2d");
    if (!draw) throw new Error(t("This browser cannot edit videos."));
    const output = context.createMediaStreamDestination();
    if (options.audioUrl) {
      // A song in the file store is at another address. Web Audio hears only silence from it unless it was asked for with
      // CORS, and a copy the browser kept from an ordinary play has no CORS headers. So it is fetched anew.
      if (!options.audioUrl.startsWith("blob:")) {
        const sound = await fetch(options.audioUrl, { cache: "reload" }).then((answer) => answer.ok ? answer.blob() : null).catch(() => null);
        if (!sound) throw new Error(t("The sound could not be loaded. Try again, or remove it."));
        song = URL.createObjectURL(sound);
      }
      music = new Audio(song || options.audioUrl);
      music.loop = true;
      context.createMediaElementSource(music).connect(output);
      video.muted = true;
    } else {
      context.createMediaElementSource(video).connect(output);
    }
    await context.resume();
    const stream = canvas.captureStream(30);
    for (const track of output.stream.getAudioTracks()) stream.addTrack(track);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
    const finished = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(parts, { type }));
      recorder.onerror = () => reject(new Error(t("This video could not be prepared.")));
    });
    let running = true;
    const paint = () => {
      if (!running) return;
      draw.filter = filterCss(options.filter);
      draw.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (Number.isFinite(video.duration) && video.duration > 0) onProgress(Math.min(1, video.currentTime / video.duration));
      window.requestAnimationFrame(paint);
    };
    video.playbackRate = options.speed;
    recorder.start(500);
    await Promise.all([video.play(), music?.play()]);
    paint();
    await new Promise<void>((resolve, reject) => {
      const failed = () => reject(new Error(t("This video could not be prepared.")));
      video.onended = () => resolve();
      video.onerror = failed;
      // A page that is left gets no frames to draw. The video, the song and the recording wait until it is back.
      follow = () => {
        if (document.hidden) {
          if (recorder.state === "recording") recorder.pause();
          video.pause();
          music?.pause();
        } else if (recorder.state === "paused") {
          recorder.resume();
          // Leaving again right away interrupts the start, which is no failure.
          void Promise.all([context.resume(), video.play(), music?.play()]).catch((cause: unknown) => { if ((cause as Error).name !== "AbortError") failed(); });
        }
      };
      document.addEventListener("visibilitychange", follow);
      follow();
    });
    running = false;
    recorder.stop();
    const blob = await finished;
    if (!blob.size) throw new Error(t("This video could not be prepared."));
    return videoFile(blob);
  } finally {
    if (follow) document.removeEventListener("visibilitychange", follow);
    music?.pause();
    video.pause();
    URL.revokeObjectURL(url);
    if (song) URL.revokeObjectURL(song);
    void context.close().catch(() => undefined);
  }
}
