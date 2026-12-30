// A status on the whole screen, one after another.
import { t } from "../../i18n";
import { useMemo, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { fittingVideo, photoCopy, stillOf } from "../../utils/speed";
import { Glyph } from "./Glyph";
import { FaceButton, ago, errorText, useSocial } from "./context";
import { useLayer } from "../../utils/layers";
import { groupStories } from "./Stories";

const imageSeconds = 5;

export function StoryViewer({ authorId, onClose }: { authorId: string; onClose: () => void }) {
  const { user, updates, openProfile, viewStory, deleteStory, sendText, chats, notify } = useSocial();
  // Fixed when opened, so marking stories as seen does not reorder them under the finger.
  const [order] = useState(() => groupStories(updates, user.id).map((group) => group.authorId));
  const groups = groupStories(updates, user.id);
  const [author, setAuthor] = useState(authorId);
  const [index, setIndex] = useState(() => Math.max(0, (groups.find((group) => group.authorId === authorId)?.items ?? []).findIndex((item) => !item.viewed)));
  /** The bar of the story on the screen. Its length is written straight to the page, once for each frame. */
  const bar = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);
  const [reply, setReply] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; at: number } | null>(null);
  const group = groups.find((item) => item.authorId === author);
  const place = group ? Math.min(index, group.items.length - 1) : 0;
  const story = group?.items[place];

  const go = (step: number) => {
    if (!group) return onClose();
    const next = place + step;
    if (next >= 0 && next < group.items.length) return setIndex(next);
    const other = groups.find((item) => item.authorId === order[order.indexOf(author) + step]);
    if (!other) return step > 0 ? onClose() : setIndex(0);
    setAuthor(other.authorId);
    setIndex(step > 0 ? 0 : other.items.length - 1);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayer(onClose);

  const hasStory = Boolean(story);
  useEffect(() => { if (!hasStory) closeRef.current(); }, [hasStory]);
  useEffect(() => {
    if (story && story.authorId !== user.id && !story.viewed) void viewStory(story.id).catch(() => undefined);
  }, [story?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "ArrowRight") goRef.current(1);
      if (event.key === "ArrowLeft") goRef.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const isVideo = Boolean(story?.media?.mimeType.startsWith("video/"));
  const shownVideo = useMemo(() => isVideo && story?.media ? fittingVideo(story.media.url) : undefined, [isVideo, story?.media?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const spent = useRef({ id: "", ms: 0 });
  useEffect(() => {
    if (!hasStory || !story) return;
    if (spent.current.id !== story.id) spent.current = { id: story.id, ms: 0 };
    const fill = (share: number) => { if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, share)})`; };
    if (paused) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now: number) {
      const player = video.current;
      if (isVideo) fill(player?.duration ? player.currentTime / player.duration : 0);
      else {
        spent.current.ms += Math.min(100, now - last);
        const share = spent.current.ms / (imageSeconds * 1000);
        fill(share);
        if (share >= 1) { goRef.current(1); return; }
      }
      last = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [story?.id, hasStory, paused, isVideo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (paused) element.pause();
    else void element.play().catch(() => { element.muted = true; void element.play().catch(() => undefined); });
  }, [paused, story?.id]);
  if (!story || !group) return null;

  // Tap the sides to move, hold to pause, drag down to close.
  const down = (event: PointerEvent) => {
    if (event.target instanceof Element && event.target.closest("button, input, form")) return;
    press.current = { x: event.clientX, y: event.clientY, at: Date.now() };
    setPaused(true);
  };
  const move = (event: PointerEvent) => {
    if (!press.current || !card.current) return;
    const dy = event.clientY - press.current.y;
    card.current.style.transition = "none";
    card.current.style.transform = dy > 10 ? `translateY(${dy * 0.7}px) scale(${Math.max(0.8, 1 - dy / 1600)})` : "";
  };
  const settle = () => {
    press.current = null;
    setPaused(false);
    if (card.current) { card.current.style.transition = "transform .2s"; card.current.style.transform = ""; }
  };
  const up = (event: PointerEvent) => {
    const from = press.current;
    settle();
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (dy > 110 && dy > Math.abs(dx)) return onClose();
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) return go(dx < 0 ? 1 : -1);
    if (Date.now() - from.at > 350 || Math.hypot(dx, dy) > 14) return;
    const box = event.currentTarget.getBoundingClientRect();
    go((event.clientX - box.left) / box.width < 0.33 ? -1 : 1);
  };
  const say = (text: string, done: string) => void sendText(story.authorId, text).then(() => notify(done)).catch((cause: unknown) => notify(errorText(cause)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = reply.trim();
    if (!text) return;
    setReply("");
    say(text, t("Sent to {name}.", { name: story.authorName }));
  };
  const canReply = story.authorId !== user.id && chats.some((chat) => chat.id === story.authorId);
  return <div className="so-story-viewer theme-dark" role="dialog" aria-modal="true" aria-label={t("{authorName}'s story", { authorName: story.authorName })}>
    <div className="so-story-card" ref={card} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={settle} onContextMenu={(event) => event.preventDefault()}>
      <div className={`so-story-body${story.media ? "" : " is-text"}`} key={story.id}>
        {story.media && isVideo && <video ref={video} src={shownVideo} playsInline autoPlay data-goes-on="" poster={stillOf(story.media.url)} onEnded={() => go(1)} />}
        {story.media?.mimeType.startsWith("image/") && <img src={photoCopy(story.media.url, 420)} alt={story.caption || t("{authorName}'s story", { authorName: story.authorName })} draggable={false} />}
        {story.caption && <p>{story.caption}</p>}
      </div>
      <div className="so-story-top">
        <div className="so-story-bars">{group.items.map((item, at) => <i key={item.id}><b key={at === place ? "now" : "then"} ref={at === place ? bar : undefined} style={{ transform: `scaleX(${at < place ? 1 : 0})` }} /></i>)}</div>
        <div className="so-story-who">
          <FaceButton id={story.authorId} name={story.authorName} size={34} onClick={() => { onClose(); openProfile(story.authorId); }} />
          <strong>{story.authorId === user.id ? t("Your story") : story.authorName}</strong><small>{ago(story.createdAt)}</small>
          {story.audience === "close" && <span className="story-close-badge">{t("Close friends")}</span>}
          <span className="so-grow" />
          {story.authorId === user.id && <button type="button" className="so-icon" aria-label={t("Delete this update")} onClick={() => { setPaused(true); void deleteStory(story.id).catch((cause: unknown) => notify(errorText(cause, t("Could not delete this story.")))).finally(() => setPaused(false)); }}><Glyph name="trash" size={20} /></button>}
          <button type="button" className="so-icon" aria-label={t("Close story")} onClick={onClose}><Glyph name="close" size={22} /></button>
        </div>
      </div>
      <button type="button" className="so-story-side is-left" aria-label={t("Previous story")} onClick={() => go(-1)}><Glyph name="right" size={18} /></button>
      <button type="button" className="so-story-side is-right" aria-label={t("Next story")} onClick={() => go(1)}><Glyph name="right" size={18} /></button>
    </div>
    {canReply && <form className="so-story-reply" onSubmit={submit}>
      <input value={reply} maxLength={1000} placeholder={t("Reply to {name}…", { name: story.authorName.split(" ")[0] })} aria-label={t("Reply to this story")} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onChange={(event) => setReply(event.target.value)} />
      {reply.trim()
        ? <button type="submit" className="so-icon" aria-label={t("Send reply")}><Glyph name="send" /></button>
        : <button type="button" className="so-icon" aria-label={t("Send a heart")} onClick={() => say("❤️", t("❤️ sent."))}><Glyph name="heart" /></button>}
    </form>}
  </div>;
}
