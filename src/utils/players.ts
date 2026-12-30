// How everything that plays behaves, whatever part of INChat it stands in. A video stops when INChat is left, like in every
// other app; a voice message goes on, with its buttons on the lock screen and in the notification. Only one thing is heard at
// a time. The pictures and the sound of a call (they have a live source) are never touched.
type Player = Pick<HTMLMediaElement, "tagName" | "paused" | "muted" | "srcObject" | "isConnected" | "duration" | "currentTime" | "playbackRate" | "play" | "pause"> & { dataset: DOMStringMap };
type Session = Pick<MediaSession, "setActionHandler" | "setPositionState"> & { metadata: MediaMetadata | null; playbackState: MediaSessionPlaybackState };
type Options = { session: Session | null; /** Settings: a voice message pauses what else plays. */ oneAtATime: () => boolean; /** Something lies over the page: a story, a call. */ covered: () => boolean };
// data-goes-on marks what plays by itself, such as a reel or a story: it stops when INChat is left and goes on when it is back.
// With "page" it belongs to the page and waits while something lies over it.

const isPlayer = (target: unknown): target is Player => ["AUDIO", "VIDEO"].includes((target as Player | null)?.tagName ?? "");
const skip = 10;

export function watchPlayers(doc: Document, { session, oneAtATime, covered }: Options) {
  const all = () => [...doc.querySelectorAll("audio, video")] as unknown as Player[];
  /** Stopped because INChat was left; those that play by themselves go on when it is back. */
  let stopped: Player[] = [];
  const stopsAway = (player: Player) => !player.srcObject && (player.tagName === "VIDEO" || player.dataset.goesOn !== undefined);
  const leave = (player: Player) => { stopped.push(player); player.pause(); };
  const hushOthers = (player: Player) => {
    if (player.muted || player.srcObject || (player.tagName === "AUDIO" && !oneAtATime())) return;
    for (const other of all()) if (other !== player && !other.paused && !other.muted && !other.srcObject) other.pause();
  };

  /** The sound that the phone shows now. */
  let shown: Player | null = null;
  const inCall = () => doc.documentElement.classList.contains("in-call");
  const tellPlace = () => {
    if (!session || !shown || !(shown.duration > 0 && Number.isFinite(shown.duration))) return;
    try { session.setPositionState({ duration: shown.duration, position: Math.min(shown.currentTime, shown.duration), playbackRate: shown.playbackRate || 1 }); } catch { /* not known here */ }
  };
  const move = (to: number) => { if (!shown) return; shown.currentTime = Math.max(0, Math.min(to, shown.duration || to)); tellPlace(); };
  const actions: [MediaSessionAction, (details: MediaSessionActionDetails) => void][] = [
    ["play", () => { void shown?.play().catch(() => undefined); }], ["pause", () => shown?.pause()], ["stop", () => { shown?.pause(); putAway(); }],
    ["seekbackward", (details) => move((shown?.currentTime ?? 0) - (details.seekOffset ?? skip))], ["seekforward", (details) => move((shown?.currentTime ?? 0) + (details.seekOffset ?? skip))],
    ["seekto", (details) => { if (details.seekTime !== undefined) move(details.seekTime); }],
  ];
  // A browser knows only some of these, and refuses the others.
  const set = (action: MediaSessionAction, work: ((details: MediaSessionActionDetails) => void) | null) => { try { session?.setActionHandler(action, work); } catch { /* not known here */ } };
  const show = (player: Player) => {
    if (!session || player.tagName !== "AUDIO" || !player.dataset.title || inCall()) return;
    shown = player;
    session.metadata = new MediaMetadata({ title: (player as Partial<Element>).closest?.("[data-secret]") ? "INChat" : player.dataset.title, artist: "INChat", artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] });
    session.playbackState = "playing";
    for (const [action, work] of actions) set(action, work);
    tellPlace();
  };
  function putAway() {
    if (!session || !shown) return;
    shown = null;
    if (inCall()) return;
    for (const [action] of actions) set(action, null);
    session.metadata = null;
    session.playbackState = "none";
  }

  const heard = (name: string, work: (player: Player) => void) => doc.addEventListener(name, (event) => { if (isPlayer(event.target)) work(event.target); }, true);
  heard("play", (player) => {
    if (doc.hidden && stopsAway(player)) return leave(player);
    hushOthers(player);
    show(player);
  });
  heard("volumechange", (player) => { if (!player.paused) hushOthers(player); });
  heard("pause", (player) => { if (player === shown && session && !inCall()) { session.playbackState = "paused"; tellPlace(); } });
  heard("ended", (player) => { if (player === shown) putAway(); });
  heard("emptied", (player) => { if (player === shown) putAway(); });
  for (const name of ["seeked", "ratechange", "durationchange"]) heard(name, (player) => { if (player === shown) tellPlace(); });

  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) { for (const player of all()) if (!player.paused && stopsAway(player)) leave(player); return; }
    const back = stopped;
    stopped = [];
    for (const player of new Set(back)) if (player.dataset.goesOn !== undefined && !(player.dataset.goesOn === "page" && covered()) && player.isConnected && player.paused) void player.play().catch(() => undefined);
  });
}
