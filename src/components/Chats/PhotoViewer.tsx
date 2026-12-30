import { fittingVideo, nearest, photoCopy, stillOf } from "../../utils/speed";
import { t } from "../../i18n";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { growFrom } from "../../utils/motion";
import { createPortal } from "react-dom";
import { usePrefs } from "../../utils/prefs";
import { useLayer } from "../../utils/layers";
import { Icon } from "../Icon";
import type { MediaFile } from "../../types";
import { useOpenFiles } from "./useOpenFiles";
import { VideoPlayer, type VideoPlayerHandle } from "./VideoPlayer";

type View = { zoom: number; x: number; y: number };
const still: View = { zoom: 1, x: 0, y: 0 };
const most = 5;

/** Full-screen photos and videos. Two fingers or a double tap zoom, a pull up or down closes, a pull to the
    side goes on. With "tap to show next media", the side thirds move between them too. */
export function PhotoViewer({ files: given, start, from, onClose }: { files: MediaFile[]; start: number; /** The thumbnail it was opened from: the photo grows out of it. */ from?: DOMRect; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  // An encrypted photo or video is opened when its turn comes; its lighter copy shows until then.
  const files = useOpenFiles(given, (_, place) => place === index ? "whole" : "none");
  const file = files[index];
  const video = file.mimeType.startsWith("video/");
  const { tapNextMedia } = usePrefs();
  const screen = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const film = useRef<VideoPlayerHandle>(null);
  const view = useRef<View>(still);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pull = useRef({ x: 0, y: 0, dx: 0, dy: 0, at: 0, moved: false, pinched: false });
  const lastTap = useRef({ at: 0, x: 0, y: 0, timer: 0 });
  useLayer(onClose);

  const show = (next: View, smooth = false) => {
    const image = picture.current;
    if (!image) return;
    // The photo never leaves its own edges behind.
    const roomX = Math.max(0, (image.offsetWidth * next.zoom - window.innerWidth) / 2);
    const roomY = Math.max(0, (image.offsetHeight * next.zoom - window.innerHeight) / 2);
    view.current = { zoom: next.zoom, x: Math.max(-roomX, Math.min(roomX, next.x)), y: Math.max(-roomY, Math.min(roomY, next.y)) };
    image.style.transition = smooth ? "transform .26s cubic-bezier(.2, .8, .2, 1)" : "none";
    image.style.transform = `translate3d(${view.current.x}px, ${view.current.y}px, 0) scale(${view.current.zoom})`;
    screen.current?.classList.toggle("is-zoomed", next.zoom > 1.01);
  };
  /** Zooms while what is under the point stays under it. */
  const zoomAt = (zoom: number, x: number, y: number, smooth = false) => {
    const { zoom: was, x: wasX, y: wasY } = view.current;
    const to = Math.max(1, Math.min(most, zoom));
    const cx = x - window.innerWidth / 2;
    const cy = y - window.innerHeight / 2;
    show(to === 1 ? still : { zoom: to, x: cx - (cx - wasX) * to / was, y: cy - (cy - wasY) * to / was }, smooth);
  };
  const drag = (dx: number, dy: number, smooth = false) => {
    const image = screen.current?.querySelector<HTMLElement>(".photo-stage");
    if (!image) return;
    image.style.transition = smooth ? "transform .26s cubic-bezier(.2, .8, .2, 1)" : "none";
    image.style.transform = dx || dy ? `translate3d(${dx}px, ${dy}px, 0) scale(${1 - Math.min(0.25, Math.abs(dy) / 1200)})` : "";
    screen.current!.style.setProperty("--veil-left", String(1 - Math.min(0.85, Math.abs(dy) / 420)));
  };
  const step = (by: number) => {
    if (files.length < 2) return;
    setIndex((current) => (current + by + files.length) % files.length);
  };
  useEffect(() => { show(still); drag(0, 0); if (!video) screen.current?.classList.remove("is-resting"); }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  // The first photo grows out of the thumbnail that was tapped, once its size is known.
  useLayoutEffect(() => {
    const image = picture.current;
    const stage = screen.current?.querySelector<HTMLElement>(".photo-stage");
    if (!from || !image || !stage) return;
    screen.current?.classList.add("is-grown");
    const grow = () => { growFrom(stage, from, image.getBoundingClientRect()); };
    if (image.complete && image.naturalWidth) grow();
    else image.addEventListener("load", grow, { once: true });
    return () => image.removeEventListener("load", grow);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
      else if (event.key === "+" || event.key === "=") zoomAt(view.current.zoom * 1.4, window.innerWidth / 2, window.innerHeight / 2, true);
      else if (event.key === "-") zoomAt(view.current.zoom / 1.4, window.innerWidth / 2, window.innerHeight / 2, true);
    };
    const onWheel = (event: WheelEvent) => {
      if (!picture.current) return;
      event.preventDefault();
      zoomAt(view.current.zoom * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0022)), event.clientX, event.clientY);
    };
    const box = screen.current;
    window.addEventListener("keydown", onKey);
    box?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      box?.removeEventListener("wheel", onWheel);
      window.clearTimeout(lastTap.current.timer);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The copy that the chat already shows is there at once; the whole photo takes its place when it has arrived.
  const [whole, setWhole] = useState("");
  useEffect(() => {
    if (video || window.innerWidth > 700) { setWhole(file.url); return; }
    let live = true;
    const loading = new Image();
    loading.src = nearest(file.url);
    void loading.decode().catch(() => undefined).then(() => { if (live) setWhole(file.url); });
    return () => { live = false; };
  }, [file.url, video]);
  const spread = () => {
    const [one, two] = [...fingers.current.values()];
    return { size: Math.hypot(one.x - two.x, one.y - two.y), x: (one.x + two.x) / 2, y: (one.y + two.y) / 2 };
  };
  const down = (event: ReactPointerEvent) => {
    if ((event.target as Element).closest(".photo-viewer-bar, .film button, .film-bar")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!fingers.current.size) pull.current = { x: event.clientX, y: event.clientY, dx: 0, dy: 0, at: Date.now(), moved: false, pinched: false };
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  const move = (event: ReactPointerEvent) => {
    const was = fingers.current.get(event.pointerId);
    if (!was) return;
    const state = pull.current;
    if (fingers.current.size === 2 && !video) {
      const before = spread();
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const after = spread();
      state.moved = state.pinched = true;
      const { zoom, x, y } = view.current;
      view.current = { zoom, x: x + after.x - before.x, y: y + after.y - before.y };
      zoomAt(zoom * after.size / Math.max(1, before.size), after.x, after.y);
      return;
    }
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size > 1) return;
    state.dx = event.clientX - state.x;
    state.dy = event.clientY - state.y;
    if (!state.moved && Math.hypot(state.dx, state.dy) < 8) return;
    state.moved = true;
    if (view.current.zoom > 1.01) show({ ...view.current, x: view.current.x + event.clientX - was.x, y: view.current.y + event.clientY - was.y });
    else if (!state.pinched) drag(Math.abs(state.dx) > Math.abs(state.dy) ? files.length > 1 ? state.dx : 0 : state.dx * 0.4, Math.abs(state.dy) >= Math.abs(state.dx) ? state.dy : 0);
  };
  const up = (event: ReactPointerEvent) => {
    if (!fingers.current.delete(event.pointerId) || fingers.current.size) return;
    const state = pull.current;
    if (view.current.zoom > 1.01 || state.pinched) {
      if (view.current.zoom < 1.05) show(still, true);
      if (state.moved) return;
    } else if (state.moved) {
      const fast = Math.max(Math.abs(state.dx), Math.abs(state.dy)) / Math.max(1, Date.now() - state.at) > 0.6;
      if (Math.abs(state.dy) > Math.abs(state.dx) && (Math.abs(state.dy) > 120 || fast && Math.abs(state.dy) > 40)) return onClose();
      drag(0, 0, true);
      if (Math.abs(state.dx) > Math.abs(state.dy) && (Math.abs(state.dx) > 70 || fast && Math.abs(state.dx) > 30)) step(state.dx < 0 ? 1 : -1);
      return;
    }
    if (event.type === "pointercancel") return;
    const { clientX: x, clientY: y } = event;
    // A film reads its own taps: play and pause, or ten seconds on. It closes with a pull, the cross or Back.
    if (video) { film.current?.tap(x); return; }
    const tap = lastTap.current;
    window.clearTimeout(tap.timer);
    if (Date.now() - tap.at < 300 && Math.hypot(x - tap.x, y - tap.y) < 40) {
      tap.at = 0;
      zoomAt(view.current.zoom > 1.01 ? 1 : 2.5, x, y, true);
      return;
    }
    Object.assign(tap, { at: Date.now(), x, y });
    const side = x / window.innerWidth;
    const act = () => {
      if (view.current.zoom > 1.01) return;
      if (tapNextMedia && files.length > 1 && side > 0.67) step(1);
      else if (tapNextMedia && files.length > 1 && side < 0.33) step(-1);
      else onClose();
    };
    // Wait a moment: the next tap may make it a double one.
    tap.timer = window.setTimeout(act, 310);
  };
  return createPortal(<div ref={screen} className="photo-viewer" role="dialog" aria-modal="true" aria-label={file.name}
    onClick={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
    <div className="photo-stage">{video ? <VideoPlayer key={file.url} ref={film} src={fittingVideo(file.url)} poster={file.still ?? stillOf(file.url)} label={file.name} autoPlay tapsGiven onButtons={(shown) => screen.current?.classList.toggle("is-resting", !shown)} /> : <img key={file.url} ref={picture} src={whole === file.url ? nearest(file.url) : photoCopy(file.url, files.length === 1 ? 300 : 190)} alt={file.name} draggable={false} />}</div>
    <div className="photo-viewer-bar" onClick={(event) => event.stopPropagation()}>
      <button type="button" aria-label={t("Close photo")} onClick={onClose}><Icon name="close" /></button>
      <span>{files.length > 1 ? t("{at} of {total}", { at: index + 1, total: files.length }) : file.name}</span>
      <a href={file.url} download={file.name} aria-label={t("Download photo")}><Icon name="down" /></a>
    </div>
  </div>, document.body);
}
