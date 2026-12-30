// INChat's own player for a film: in a chat and in the preview before sending. A tap plays and pauses, two taps on a side
// skip ten seconds, the line at the bottom goes to any moment. The buttons go away three seconds after the last touch.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type SyntheticEvent } from "react";
import { t } from "../../i18n";
import { doubleTap, filmTaps } from "../../utils/filmTaps";
import { clock } from "../../utils/initials";
import { Icon } from "../Icon";
import { Glyph } from "../Social/Glyph";

const restAfter = 3000;
const skip = 10;
const shapes = {
  back: "M11.5 4.5A8 8 0 1 1 4.2 10M11.5 1.5v6l-4.5-3z",
  forward: "M12.5 4.5A8 8 0 1 0 19.8 10M12.5 1.5v6l4.5-3z",
  whole: "M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15",
  part: "M9 4v3.5A1.5 1.5 0 0 1 7.5 9H4M20 9h-3.5A1.5 1.5 0 0 1 15 7.5V4M15 20v-3.5a1.5 1.5 0 0 1 1.5-1.5H20M4 15h3.5A1.5 1.5 0 0 1 9 16.5V20",
};
const Shape = ({ name, size = 24, ten = false }: { name: keyof typeof shapes; size?: number; ten?: boolean }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d={shapes[name]} />{ten && <text x="12" y="15.4" textAnchor="middle" fontSize="7.4" fontWeight="700" fill="currentColor" stroke="none">10</text>}
</svg>;

type Turning = ScreenOrientation & { lock?: (to: string) => Promise<void> };
/** An iPhone shows only a video itself on the whole screen. */
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export type VideoPlayerHandle = { /** A tap at this place on the screen, from a page that takes the touches itself. */ tap: (x: number) => void };

export const VideoPlayer = forwardRef<VideoPlayerHandle, {
  src?: string;
  poster?: string;
  label: string;
  autoPlay?: boolean;
  /** The page around it reads the touches and hands the taps on. */
  tapsGiven?: boolean;
  /** Tells whether the buttons show. */
  onButtons?: (shown: boolean) => void;
}>(function VideoPlayer({ src, poster, label, autoPlay = false, tapsGiven = false, onButtons }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const line = useRef<HTMLInputElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(false);
  const [awake, setAwake] = useState(true);
  const [muted, setMuted] = useState(false);
  const [length, setLength] = useState(0);
  const [whole, setWhole] = useState(false);
  const [skipped, setSkipped] = useState<{ to: "back" | "forward"; seconds: number; key: number } | null>(null);
  const rest = useRef(0);
  const later = useRef(0);
  const taps = useRef(filmTaps());
  /** Where the line is held; the film follows as fast as it can. */
  const held = useRef<number | null>(null);
  const asked = useRef(-1);
  const shown = awake || !playing;
  const mayGrow = typeof document !== "undefined" && (document.fullscreenEnabled || "webkitEnterFullscreen" in HTMLVideoElement.prototype);

  const wake = useCallback(() => {
    setAwake(true);
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => { if (held.current === null) setAwake(false); }, restAfter);
  }, []);
  useEffect(() => { wake(); return () => { window.clearTimeout(rest.current); window.clearTimeout(later.current); }; }, [wake]);
  useEffect(() => { onButtons?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Written straight to the page: a film at 120 pictures a second must not draw the app again each time. */
  const write = useCallback(() => {
    const player = video.current;
    if (!player || !line.current || !words.current) return;
    const at = held.current ?? player.currentTime;
    if (held.current === null) line.current.value = String(at);
    const text = `${clock(at)} / ${clock(Number.isFinite(player.duration) ? player.duration : 0)}`;
    if (words.current.textContent !== text) { words.current.textContent = text; line.current.setAttribute("aria-valuetext", text); }
  }, []);
  useEffect(() => {
    write();
    if (!playing || !shown) return;
    let frame = requestAnimationFrame(function step() { write(); frame = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(frame);
  }, [playing, shown, length, write]);

  const toggle = useCallback(() => {
    const player = video.current;
    if (!player) return;
    if (player.paused) void player.play().catch(() => undefined); else player.pause();
    wake();
  }, [wake]);
  const goTo = useCallback((to: number) => {
    const player = video.current;
    // Before anything of it has arrived there is no place to go to.
    if (!player || player.readyState < 1) return;
    held.current = Math.max(0, Math.min(to, Number.isFinite(player.duration) ? player.duration : to));
    if (!player.seeking) player.currentTime = asked.current = held.current;
    write();
  }, [write]);
  const settled = () => {
    const player = video.current;
    if (!player) return;
    // The line moved on while the film was looking for the place before.
    if (held.current !== null && held.current !== asked.current) { player.currentTime = asked.current = held.current; return; }
    if (!line.current?.matches(":active")) held.current = null;
    write();
  };
  const jump = useCallback((to: "back" | "forward") => {
    const player = video.current;
    if (!player) return;
    goTo((held.current ?? player.currentTime) + (to === "forward" ? skip : -skip));
    setSkipped((was) => ({ to, seconds: was?.to === to && performance.now() - was.key < 700 ? was.seconds + skip : skip, key: performance.now() }));
    wake();
  }, [goTo, wake]);
  const tap = useCallback((x: number) => {
    const place = box.current?.getBoundingClientRect();
    if (!place?.width) return;
    const meaning = taps.current.tap((x - place.left) / place.width, performance.now());
    window.clearTimeout(later.current);
    if (meaning === "toggle") toggle();
    else if (meaning === "wait") later.current = window.setTimeout(toggle, doubleTap);
    else jump(meaning);
  }, [toggle, jump]);
  useImperativeHandle(ref, () => ({ tap }), [tap]);

  useEffect(() => {
    const follow = () => setWhole(document.fullscreenElement === box.current && box.current !== null);
    document.addEventListener("fullscreenchange", follow);
    return () => document.removeEventListener("fullscreenchange", follow);
  }, []);
  const grow = async () => {
    wake();
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => undefined); return; }
    const player = video.current as AppleVideo | null;
    if (!box.current?.requestFullscreen) { player?.webkitEnterFullscreen?.(); return; }
    try {
      await box.current.requestFullscreen({ navigationUI: "hide" });
      // A wide film turns the phone's picture on its side, where the phone allows it.
      if (player && player.videoWidth > player.videoHeight) await (screen.orientation as Turning | undefined)?.lock?.("landscape");
    } catch { /* it stays as it is */ }
  };
  const quiet = (event: SyntheticEvent) => event.stopPropagation();

  return <div ref={box} className={`film${shown ? " is-awake" : ""}${whole ? " is-whole" : ""}`} role="group" aria-label={label}
    onPointerMove={(event) => { if (event.pointerType === "mouse") wake(); }} onFocus={wake}
    onClick={tapsGiven ? undefined : (event) => { event.stopPropagation(); if (!(event.target as Element).closest("button, input")) tap(event.clientX); }}
    onKeyDown={(event) => { if (event.target === event.currentTarget && event.key === " ") { event.preventDefault(); toggle(); } }}>
    <video ref={video} src={src || undefined} poster={poster} autoPlay={autoPlay} muted={muted} playsInline preload="metadata" controlsList="nodownload noremoteplayback" disablePictureInPicture disableRemotePlayback aria-label={label}
      onPlay={() => { setPlaying(true); wake(); }} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onDurationChange={(event) => setLength(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)} onTimeUpdate={write} onSeeked={settled} />
    {skipped && <span key={skipped.key} className={`film-skipped is-${skipped.to}`} aria-hidden="true"><Shape name={skipped.to} size={30} />{skipped.seconds}</span>}
    <div className="film-middle">
      <button type="button" className="film-button" aria-label={t("Back 10 seconds")} onClick={() => jump("back")}><Shape name="back" size={30} ten /></button>
      <button type="button" className="film-play" aria-label={playing ? t("Pause video") : t("Play video")} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={36} /></button>
      <button type="button" className="film-button" aria-label={t("Forward 10 seconds")} onClick={() => jump("forward")}><Shape name="forward" size={30} ten /></button>
    </div>
    <div className="film-bar" onPointerDown={quiet} onTouchStart={quiet} onTouchEnd={quiet}>
      <input ref={line} type="range" min={0} max={length || 1} step="any" defaultValue={0} disabled={!length} aria-label={t("Position in the video")}
        onInput={(event) => { goTo(Number(event.currentTarget.value)); wake(); }} onPointerUp={() => { if (!video.current?.seeking) held.current = null; wake(); }} onKeyDown={quiet} />
      <span ref={words} className="film-time">0:00 / 0:00</span>
      <button type="button" className="film-button" aria-label={muted ? t("Turn sound on") : t("Turn sound off")} onClick={() => { setMuted(!muted); wake(); }}><Glyph name={muted ? "mute" : "sound"} size={23} /></button>
      {mayGrow && <button type="button" className="film-button" aria-label={whole ? t("Leave full screen") : t("Full screen")} onClick={() => void grow()}><Shape name={whole ? "part" : "whole"} /></button>}
    </div>
  </div>;
});
