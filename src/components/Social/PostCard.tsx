// One post in a feed: header, media that likes on a double tap, actions, caption.
import { t } from "../../i18n";
import { enough, leavesNow, showsNow } from "../../utils/playing";
import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import { Glyph } from "./Glyph";
import { FaceButton, FollowButton, compact, errorText, postDate, useSocialCore } from "./context";
import { markInterest, usePostSheets } from "./PostSheets";
import type { FeedPost } from "../../types";
import { mayMove, usePrefs } from "../../utils/prefs";
import { useVideoSource } from "../../hooks/useVideoSource";
import { watched } from "../../services/watched";
import { Caption } from "./Caption";
import { Gallery } from "./Gallery";
import { photoCopy, stillOf } from "../../utils/speed";

/** Tells a single tap from a double tap. `onSingle` waits until a second tap is no longer possible. */
export function useTaps(onSingle: (() => void) | undefined, onDouble: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const last = useRef(0);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    onPointerDown: (event: PointerEvent) => { start.current = { x: event.clientX, y: event.clientY }; },
    onPointerCancel: () => { start.current = null; },
    onPointerUp: (event: PointerEvent) => {
      const from = start.current;
      start.current = null;
      if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 14) return;
      if (event.target instanceof Element && event.target.closest("button, a, input")) return;
      const now = Date.now();
      if (now - last.current < 320) {
        last.current = 0;
        window.clearTimeout(timer.current);
        onDouble();
        return;
      }
      last.current = now;
      if (onSingle) timer.current = window.setTimeout(onSingle, 330);
    },
  };
}

/** Feed videos share one sound switch, like a single player. */
let feedMuted = true;
const muteListeners = new Set<(muted: boolean) => void>();
export function useFeedMuted(): [boolean, (muted: boolean) => void] {
  const [muted, setMuted] = useState(feedMuted);
  useEffect(() => {
    muteListeners.add(setMuted);
    return () => { muteListeners.delete(setMuted); };
  }, []);
  return [muted, (next) => { feedMuted = next; muteListeners.forEach((listener) => listener(next)); }];
}

/** `onWatched`: it played for a few seconds. */
function FeedVideo({ url, label, onWatched }: { url: string; label: string; onWatched: () => void }) {
  const { autoplay: allowed } = useSocialCore();
  // Where videos may not start by themselves (Power saving), they wait for a tap like with Reels autoplay off.
  usePrefs();
  const autoplay = allowed && mayMove("videos");
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useFeedMuted();
  const [close, setClose] = useState(false);
  const source = useVideoSource(ref, url, close);
  const watching = useRef(0);
  useEffect(() => () => window.clearTimeout(watching.current), []);
  // A video far down the page loads nothing; one screen away it gets ready.
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => setClose(entry.isIntersecting), { rootMargin: "120% 0px" });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  useEffect(() => {
    const video = ref.current;
    if (!video || !autoplay) return;
    const observer = new IntersectionObserver((entries) => showsNow(video, entries[entries.length - 1].intersectionRatio), { threshold: [0, 0.3, enough, 0.7, 0.85, 1] });
    observer.observe(video);
    return () => { observer.disconnect(); leavesNow(video); };
  }, [autoplay, url, close]);
  return <>
    <video ref={ref} src={close ? source.src : undefined} poster={stillOf(url)} muted={muted} loop playsInline preload="metadata" aria-label={label} onLoadedMetadata={source.onReady} onWaiting={source.onWaiting} onPlaying={() => { source.onPlaying(); window.clearTimeout(watching.current); watching.current = window.setTimeout(onWatched, 3000); }} onPause={() => window.clearTimeout(watching.current)} />
    <button type="button" className="so-sound" aria-label={muted ? t("Turn sound on") : t("Turn sound off")} onClick={() => setMuted(!muted)}><Glyph name={muted ? "mute" : "sound"} size={14} /></button>
  </>;
}

export const PostCard = memo(function PostCard({ post, askInterest = false, onAnswered }: { post: FeedPost; askInterest?: boolean; onAnswered?: () => void }) {
  const { user, react, openReel, openProfile, followState, people, notify } = useSocialCore();
  const sheets = usePostSheets();
  const [heart, setHeart] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const toggle = (action: "like" | "repost" | "save", active: boolean) => void react(post.id, action, active).catch((cause: unknown) => notify(errorText(cause)));
  const doubleTap = () => {
    setHeart(Date.now());
    if (!post.liked) toggle("like", true);
  };
  const isVideo = post.media?.mimeType.startsWith("video/");
  const taps = useTaps(isVideo && post.kind === "reel" ? () => openReel(post.id) : undefined, doubleTap);
  const state = followState(post.authorId);
  // Someone connected is a friend, not a suggestion, followed or not.
  const suggested = state === "none" && people.get(post.authorId)?.status !== "connected";
  const long = post.caption.length > 90 || post.caption.includes("\n");
  return <article className="so-post" data-post-id={post.id}>
    <header>
      <FaceButton id={post.authorId} name={post.authorName} size={34} />
      <button type="button" className="so-post-author" onClick={() => openProfile(post.authorId)}><strong>{post.authorName}</strong><small>{suggested ? t("Suggested for you") : post.kind === "reel" ? t("Reel") : postDate(post.createdAt)}</small></button>
      {state !== "following" && state !== "self" && <FollowButton id={post.authorId} name={post.authorName} className="is-outline" />}
      <button type="button" className="so-icon" aria-label={t("More options for this {kind}", { kind: t(post.kind) })} onClick={() => sheets.more(post)}><Glyph name="lines" /></button>
    </header>
    <div className={`so-media${post.media ? "" : " is-text"}`} {...taps}>
      {post.gallery ? <Gallery files={post.gallery} label={post.caption || t("{authorName}'s post", { authorName: post.authorName })} /> : post.media?.mimeType.startsWith("image/") && <img src={photoCopy(post.media.url, 420)} width={post.media.width} height={post.media.height} alt={post.caption || t("{authorName}'s post", { authorName: post.authorName })} loading="lazy" decoding="async" draggable={false} />}
      {post.media && isVideo && <FeedVideo url={post.media.url} onWatched={() => watched(user.id, post.id)} label={t(post.kind === "reel" ? "{authorName}'s reel" : "{authorName}'s post", { authorName: post.authorName })} />}
      {!post.media && <p><Caption text={post.caption} /></p>}
      {heart > 0 && <span className="so-heart" key={heart} aria-hidden="true"><Glyph name="heart" size={96} filled /></span>}
    </div>
    <div className="so-actions">
      <button type="button" className={post.liked ? "is-liked" : ""} aria-label={post.liked ? t("Unlike post") : t("Like post")} aria-pressed={post.liked} onClick={() => toggle("like", !post.liked)}><Glyph name="heart" filled={post.liked} />{post.likeCount > 0 && <span>{compact(post.likeCount)}</span>}</button>
      <button type="button" aria-label={t("View {commentCount} comments", { commentCount: post.commentCount })} onClick={() => sheets.comments(post)}><Glyph name="comment" />{post.commentCount > 0 && <span>{compact(post.commentCount)}</span>}</button>
      <button type="button" className={post.reposted ? "is-on" : ""} aria-label={post.reposted ? t("Undo repost") : t("Repost")} aria-pressed={post.reposted} onClick={() => toggle("repost", !post.reposted)}><Glyph name="repost" />{post.repostCount > 0 && <span>{compact(post.repostCount)}</span>}</button>
      <button type="button" aria-label={t("Share {kind} by {authorName}", { kind: t(post.kind), authorName: post.authorName })} onClick={() => sheets.share(post)}><Glyph name="send" /></button>
      <button type="button" className="so-action-save" aria-label={post.saved ? t("Unsave post") : t("Save post")} aria-pressed={post.saved} onClick={() => { toggle("save", !post.saved); if (!post.saved) sheets.save(post); }}><Glyph name="save" filled={post.saved} /></button>
    </div>
    {post.media && post.caption && <p className={`so-caption${expanded ? " is-open" : ""}`}><span><button type="button" onClick={() => openProfile(post.authorId)}>{post.authorName}</button> <Caption text={post.caption} /></span>{long && !expanded && <button type="button" className="so-caption-more" onClick={() => setExpanded(true)}>{t("more")}</button>}</p>}
    {post.commentCount > 0 && <button type="button" className="so-view-comments" onClick={() => sheets.comments(post)}>{post.commentCount === 1 ? t("View 1 comment") : t("View all {commentCount} comments", { commentCount: post.commentCount })}</button>}
    <small className="so-date">{postDate(post.createdAt)}</small>
    {askInterest && <div className="so-interest" role="group" aria-label={t("Are you interested in this post?")}>
      <strong>{t("Are you interested in this post?")}</strong>
      <button type="button" className="so-interest-close" aria-label={t("Dismiss")} onClick={onAnswered}><Glyph name="close" size={14} /></button>
      <button type="button" onClick={() => { onAnswered?.(); void markInterest(user.id, post.id, false, notify); }}><Glyph name="close" size={15} />{t("Not interested")}</button>
      <button type="button" onClick={() => { onAnswered?.(); void markInterest(user.id, post.id, true, notify); }}><Glyph name="check" size={15} />{t("Interested")}</button>
    </div>}
  </article>;
});
