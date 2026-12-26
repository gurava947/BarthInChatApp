// The first picture of a video, for a grid, when the server has no still of it. A video element keeps its line to the server
// open for as long as it stands on the page, and a browser opens only six to one address: a grid of videos took them all, and
// the reel or voice message that was tapped then waited behind them. Here two are read at a time, each only until its first
// picture is there, and then let go.
type Job = { url: string; done: (picture: HTMLCanvasElement | null) => void; cancelled: boolean; stop?: () => void };
const atOnce = 2;
const patience = 9000;
const kept = new Map<string, HTMLCanvasElement>();
const waiting: Job[] = [];
let busy = 0;

function next() {
  while (busy < atOnce && waiting.length) {
    const job = waiting.shift()!;
    if (job.cancelled) continue;
    busy += 1;
    read(job);
  }
}

function read(job: Job) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  let over = false;
  const finish = (picture: HTMLCanvasElement | null) => {
    if (over) return;
    over = true;
    window.clearTimeout(timer);
    // Without a source the browser closes the line at once.
    video.removeAttribute("src");
    video.load();
    busy -= 1;
    if (picture) {
      if (kept.size > 120) kept.delete(kept.keys().next().value!);
      kept.set(job.url, picture);
    }
    if (!job.cancelled) job.done(picture);
    next();
  };
  const timer = window.setTimeout(() => finish(null), patience);
  job.stop = () => finish(null);
  const draw = () => {
    if (!video.videoWidth) return finish(null);
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 360 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    finish(canvas);
  };
  // On mobile data a phone reads no further than the length by itself: going to a moment makes it fetch the picture there.
  // The very first one is often black, too.
  video.onloadedmetadata = () => { video.currentTime = Math.min(0.1, (video.duration || 1) / 2); };
  video.onseeked = () => { if (video.readyState >= 2) draw(); else video.onloadeddata = draw; };
  video.onerror = () => finish(null);
  video.src = job.url;
}

/** Calls back with the picture, or null when there is none to be had. Returns a function that gives up the place in the line. */
export function firstPicture(url: string, done: (picture: HTMLCanvasElement | null) => void) {
  const known = kept.get(url);
  if (known) { done(known); return () => undefined; }
  const job: Job = { url, done, cancelled: false };
  waiting.push(job);
  next();
  return () => { job.cancelled = true; job.stop?.(); };
}
