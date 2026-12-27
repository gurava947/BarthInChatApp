// The lighter copies of a photo or video of an encrypted chat, made on the sender's device: the server cannot see the file.
type Looks = { thumb?: string; width?: number; height?: number; small?: Blob };

const draw = async (source: CanvasImageSource, width: number, height: number, most: number, quality: number) => {
  const scale = Math.min(1, most / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, blob: () => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality)) };
};

async function firstPicture(file: File): Promise<{ source: HTMLVideoElement; width: number; height: number; done: () => void }> {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  const done = () => { video.removeAttribute("src"); video.load(); URL.revokeObjectURL(url); };
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("slow")), 8000);
    video.onloadeddata = () => { video.currentTime = Math.min(0.4, (video.duration || 1) / 3); };
    video.onseeked = () => { clearTimeout(timer); resolve(); };
    video.onerror = () => { clearTimeout(timer); reject(new Error("unreadable")); };
  }).catch((cause) => { done(); throw cause; });
  return { source: video, width: video.videoWidth, height: video.videoHeight, done };
}

/** A tiny blurred picture that travels inside the message, the file's shape, and a lighter copy when the file is big. Never fails. */
export async function looksOf(file: File): Promise<Looks> {
  try {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      const picture = await createImageBitmap(file);
      const { width, height } = picture;
      const tiny = await draw(picture, width, height, 24, 0.5);
      // A sticker keeps its see-through parts and a GIF its movement: both are sent as they are.
      const wantsSmall = file.size > 220_000 && file.type !== "image/gif" && !file.name.startsWith("sticker-");
      const small = wantsSmall ? await (await draw(picture, width, height, 1080, 0.8)).blob() : null;
      picture.close();
      return { width, height, thumb: tiny.canvas.toDataURL("image/jpeg", 0.5), ...(small && small.size < file.size * 0.7 ? { small } : {}) };
    }
    if (file.type.startsWith("video/")) {
      const { source, width, height, done } = await firstPicture(file);
      const tiny = await draw(source, width, height, 24, 0.5);
      const small = await (await draw(source, width, height, 720, 0.78)).blob();
      done();
      return { width, height, thumb: tiny.canvas.toDataURL("image/jpeg", 0.5), ...(small ? { small } : {}) };
    }
  } catch { /* It is sent without them. */ }
  return {};
}
