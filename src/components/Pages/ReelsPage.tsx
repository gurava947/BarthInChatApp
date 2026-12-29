// Reels: full-screen videos that scroll one by one, with everyone's reels or only your friends'.
import { t } from "../../i18n";
import { isCovered, useCovered } from "../../utils/playing";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { Icon } from "../Icon";
import { Glyph } from "../Social/Glyph";
import { FaceButton, FollowButton, compact, errorText, useSocial, useSocialCore } from "../Social/context";
import { useVideoSource } from "../../hooks/useVideoSource";
import { photoCopy, speedNow, stillOf } from "../../utils/speed";
import { usePostSheets } from "../Social/PostSheets";
import type { FeedPost } from "../../types";
import { useExtras } from "../../services/extras";
import { watched } from "../../services/watched";
import { buzz, usePrefs } from "../../utils/prefs";
import { soundKey, soundRefused, useVideoMuted } from "../../utils/videoSound";

/** Where the person was, so coming back from a profile or another tab continues there. */
let lastReelId = "";

/** The thin line along the bottom. On its own, because it is drawn again several times a second and the reel is not. */
function ReelTime({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const moved = () => setTime(player.currentTime);
    const known = () => setLength(Number.isFinite(player.duration) ? player.duration : 0);
    known();
    moved();
    player.addEventListener("timeupdate", moved);
    player.addEventListener("durationchange", known);
    return () => { player.removeEventListener("timeupdate", moved); player.removeEventListener("durationchange", known); };
  }, [video]);
  if (!length) return null;
  return <div className="reel-time-range-wrap" onPointerDown={(event) => event.stopPropagation()}>
    <input className="reel-time-range" type="range" min="0" max={length} step="0.01" value={Math.min(time, length)} style={{ "--played": `${Math.min(100, (time / length) * 100)}%` } as CSSProperties} onChange={(event) => {
      const next = Number(event.currentTarget.value);
      setTime(next);
      if (video.current) video.current.currentTime = next;
    }} aria-label={t("Reel playback position")} />
  </div>;
}

const ReelCard = memo(function ReelCard({ post, isActive, near, autoplayReels, loopReels, onEnded }: { post: FeedPost; isActive: boolean; /** The one before or after: its video is made ready. */ near: boolean; autoplayReels: boolean; loopReels: boolean; onEnded: () => void }) {
  const { reelsAutoScroll } = usePrefs();
  const { user, react, notify, openProfile, followState } = useSocialCore();
  const sheets = usePostSheets();
  const videoRef = useRef<HTMLVideoElement>(null);
  const pointerStart = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const tapTimer = useRef<number | null>(null);
  const holdTimer = useRef<number | null>(null);
  const holding = useRef<"" | "pause" | "fast">("");
  const [hold, setHold] = useState<"" | "pause" | "fast">("");
  const [flash, setFlash] = useState<{ kind: "play" | "pause" | "back" | "forward"; key: number } | null>(null);
  const heartTimer = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  // Upright videos fill the phone screen; wide ones keep their full picture.
  const [tall, setTall] = useState(false);
  const [muted, setMuted] = useVideoMuted("reels");
  const [captionOpen, setCaptionOpen] = useState(false);
  const mine = followState(post.authorId) === "self";
  const [heartBurst, setHeartBurst] = useState(false);
  const [playbackMessage, setPlaybackMessage] = useState("");
  const source = useVideoSource(videoRef, post.media?.url ?? "", near);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!isActive || !autoplayReels) {
      video.pause();
      setIsPlaying(false);
      return;
    }
    // Swiped away before it started: it is not started again behind the next one.
    let here = true;
    const start = () => video.play().then(() => { setIsPlaying(true); setPlaybackMessage(""); });
    void start()
      .catch((cause: unknown) => {
        if (!here || isCovered()) throw cause;
        // Browsers may refuse sound before the first tap: start silently, until that tap.
        if ((cause as DOMException | null)?.name === "NotAllowedError") { video.muted = true; soundRefused(); }
        return start();
      })
      .catch(() => { setIsPlaying(false); if (here && video.isConnected && !isCovered()) setPlaybackMessage(t("Tap to start this reel.")); });
    return () => { here = false; };
  }, [autoplayReels, isActive, post.media?.url]);
  // A reel that played for two seconds is in the history.
  useEffect(() => {
    if (!isActive || !isPlaying) return;
    const timer = window.setTimeout(() => watched(user.id, post.id), 2000);
    return () => window.clearTimeout(timer);
  }, [isActive, isPlaying, user.id, post.id]);
  // Another app or tab in front: the reel waits, sound too, and goes on when INChat is back.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isActive) return;
    let stopped = false;
    const follow = () => {
      if (document.hidden) { if (!video.paused) { stopped = true; video.pause(); } }
      else if (stopped) { stopped = false; void video.play().catch(() => undefined); }
    };
    document.addEventListener("visibilitychange", follow);
    return () => document.removeEventListener("visibilitychange", follow);
  }, [isActive]);
  // A status, the create page or a call over the reel stops it, sound too; one that was playing goes on afterwards.
  const covered = useCovered();
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !covered || !isActive || video.paused) return;
    video.pause();
    return () => { if (video.isConnected) void video.play().catch(() => undefined); };
  }, [covered, isActive]);
  // Without a wait: the picture is there before the swipe ends, unless the network has little to give.
  // The one before is not loaded ahead: it was seen already, or the reels were opened in the middle.
  const ready = isActive ? "auto" : !near ? "none" : (speedNow() ?? 3) > 1.5 ? "auto" : "metadata";

  useEffect(() => () => {
    if (heartTimer.current !== null) window.clearTimeout(heartTimer.current);
    if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
  }, []);

  // Shown at once; quick taps are sent in their order, and a refusal takes the heart back (feedAction in App.tsx).
  const updateLike = async (active: boolean) => {
    if (post.liked === active) return;
    try {
      await react(post.id, "like", active);
    } catch (cause) {
      notify(errorText(cause, t("Could not update this like.")));
    }
  };
  const showHeart = () => {
    setHeartBurst(true);
    if (heartTimer.current !== null) window.clearTimeout(heartTimer.current);
    heartTimer.current = window.setTimeout(() => {
      setHeartBurst(false);
      heartTimer.current = null;
    }, 750);
    if (!post.liked) void updateLike(true);
  };
  const showFlash = (kind: "play" | "pause" | "back" | "forward") => setFlash({ kind, key: Date.now() });
  const clearTimers = () => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  };
  const endHold = () => {
    clearTimers();
    const video = videoRef.current;
    if (holding.current === "fast" && video) video.playbackRate = 1;
    if (holding.current === "pause" && video && isActive) void video.play().catch(() => undefined);
    holding.current = "";
    setHold("");
  };
  const zoneOf = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    return x < 0.3 ? "left" : x > 0.7 ? "right" : "center";
  };
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("button, input")) {
      pointerStart.current = null;
      return;
    }
    pointerStart.current = { x: event.clientX, y: event.clientY, at: Date.now() };
    const zone = zoneOf(event);
    clearTimers();
    // Press and hold: pause and hide the controls, or play at 2x on the right edge.
    holdTimer.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (!video || !pointerStart.current) return;
      if (zone === "right" && !video.paused) {
        video.playbackRate = 2;
        holding.current = "fast";
        setHold("fast");
      } else {
        video.pause();
        holding.current = "pause";
        setHold("pause");
      }
      buzz(12);
    }, 380);
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) clearTimers();
  };
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    clearTimers();
    if (holding.current) {
      endHold();
      lastTap.current = null;
      return;
    }
    if (!start || (event.target instanceof Element && event.target.closest("button, input"))) {
      lastTap.current = null;
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    // Swipe left on a reel opens the author's profile.
    if (dx < -70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      lastTap.current = null;
      openProfile(post.authorId);
      return;
    }
    if (Math.hypot(dx, dy) > 18) {
      lastTap.current = null;
      return;
    }
    const zone = zoneOf(event);
    const previousTap = lastTap.current;
    const now = Date.now();
    if (previousTap && now - previousTap.at <= 300 && Math.hypot(event.clientX - previousTap.x, event.clientY - previousTap.y) <= 80) {
      lastTap.current = null;
      if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
      tapTimer.current = null;
      const video = videoRef.current;
      // Double tap on the edges skips 5 seconds, in the middle it likes.
      if (zone !== "center" && video && Number.isFinite(video.duration)) {
        video.currentTime = Math.max(0, Math.min(video.duration - 0.1, video.currentTime + (zone === "right" ? 5 : -5)));
        showFlash(zone === "right" ? "forward" : "back");
      } else {
        showHeart();
      }
      return;
    }
    lastTap.current = { x: event.clientX, y: event.clientY, at: now };
    // Single tap plays or pauses, once we know it is not the start of a double tap.
    if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = null;
      const video = videoRef.current;
      if (!video) return;
      showFlash(video.paused ? "play" : "pause");
      togglePlayback();
    }, 260);
  };
  const togglePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play()
        .then(() => { setIsPlaying(true); setPlaybackMessage(""); })
        .catch(() => { setIsPlaying(false); setPlaybackMessage(t("Tap to start this reel.")); });
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const act = (action: "repost" | "save", active: boolean) => void react(post.id, action, active).catch((cause: unknown) => notify(errorText(cause)));
  const isVideo = post.media?.mimeType.startsWith("video/");
  return <section className={`reel-viewer-item${hold === "pause" ? " is-holding" : ""}`} aria-label={t("Reel by {authorName}", { authorName: post.authorName })}>
    <div className="reel-viewer-frame">
      <div className="reel-viewer-media-area" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={() => { pointerStart.current = null; lastTap.current = null; endHold(); }} onContextMenu={(event) => event.preventDefault()}>
        {post.media && isVideo && <video
          ref={videoRef}
          className={`reel-viewer-media${tall ? " is-tall" : ""}`}
          src={source.src}
          poster={stillOf(post.media.url)}
          muted={muted}
          loop={loopReels && !reelsAutoScroll}
          onEnded={() => { if (reelsAutoScroll) onEnded(); }}
          playsInline
          preload={ready}
          aria-label={t("{authorName}'s reel", { authorName: post.authorName })}
          onLoadedMetadata={(event) => {
            setTall(event.currentTarget.videoHeight >= event.currentTarget.videoWidth * 1.5);
            source.onReady();
          }}
          onWaiting={source.onWaiting}
          onPlaying={source.onPlaying}
          onPlay={() => { setIsPlaying(true); setPlaybackMessage(""); }}
          onPause={() => setIsPlaying(false)}
          onError={() => setPlaybackMessage(t("This reel could not be loaded."))}
        />}
        {post.media?.mimeType.startsWith("image/") && <img className="reel-viewer-media" src={photoCopy(post.media.url, 420)} alt={post.caption || t("{authorName}'s reel", { authorName: post.authorName })} />}
        {!post.media && <div className="reel-viewer-unavailable">{t("This reel has no media.")}</div>}
        {heartBurst && <span className="reel-viewer-heart-burst" aria-hidden="true"><Glyph name="heart" size={96} filled /></span>}
        {flash && <span key={flash.key} className={`reel-gesture-flash is-${flash.kind}`} aria-hidden="true">{flash.kind === "back" ? "« 5s" : flash.kind === "forward" ? "5s »" : <Icon name={flash.kind} size={40} />}</span>}
        {hold === "fast" && <span className="reel-speed-badge" aria-live="polite">{t("2× speed")}</span>}
      </div>
      <div className="reel-viewer-gradient" aria-hidden="true" />
      {isVideo && isActive && <ReelTime video={videoRef} />}
      {isVideo && <button type="button" className="so-reel-mute" aria-label={muted ? t("Unmute reel") : t("Mute reel")} aria-pressed={!muted} onClick={() => setMuted(!muted)}><Glyph name={muted ? "mute" : "sound"} size={18} /></button>}
      <div className="so-reel-actions reel-viewer-actions" aria-label={t("Reel actions")}>
        <button type="button" className="visually-hidden" aria-label={isPlaying ? t("Pause reel") : t("Play reel")} onClick={togglePlayback} />
        <button type="button" className={`so-reel-action${post.liked ? " is-liked" : ""}`} aria-label={post.liked ? t("Unlike reel") : t("Like reel")} aria-pressed={post.liked} onClick={() => void updateLike(!post.liked)}><Glyph name="heart" size={28} filled={post.liked} /><span>{compact(post.likeCount)}</span></button>
        <button type="button" className="so-reel-action" aria-label={t("View {commentCount} comments", { commentCount: post.commentCount })} onClick={() => sheets.comments(post)}><Glyph name="comment" size={28} /><span>{compact(post.commentCount)}</span></button>
        <button type="button" className={`so-reel-action${post.reposted ? " is-on" : ""}`} aria-label={post.reposted ? t("Undo repost") : t("Repost reel")} aria-pressed={post.reposted} onClick={() => act("repost", !post.reposted)}><Glyph name="repost" size={28} />{post.repostCount > 0 && <span>{compact(post.repostCount)}</span>}</button>
        <button type="button" className="so-reel-action" aria-label={t("Share reel by {authorName}", { authorName: post.authorName })} onClick={() => sheets.share(post)}><Glyph name="send" size={28} /></button>
        <button type="button" className="so-reel-action" aria-label={post.saved ? t("Unsave reel") : t("Save reel")} aria-pressed={post.saved} onClick={() => { act("save", !post.saved); if (!post.saved) sheets.save(post); }}><Glyph name="save" size={28} filled={post.saved} /></button>
        <button type="button" className="so-reel-action" aria-label={t("More options for this reel")} onClick={() => sheets.more(post)}><Glyph name="lines" size={28} /></button>
      </div>
      <div className="so-reel-info">
        <div className="so-reel-author">
          <FaceButton id={post.authorId} name={post.authorName} size={36} />
          <button type="button" onClick={() => openProfile(post.authorId)}><strong>{post.authorName}</strong><small><Glyph name="music" size={11} />{t("Original audio")}</small></button>
          {!mine && <FollowButton id={post.authorId} name={post.authorName} className="is-outline" />}
        </div>
        {post.caption && <button type="button" className={`so-reel-caption${captionOpen ? " is-open" : ""}`} onClick={() => setCaptionOpen((open) => !open)}>{post.caption}</button>}
        {playbackMessage && <span className="reel-viewer-playback-message" role="status">{playbackMessage}</span>}
      </div>
    </div>
  </section>;
});

export function ReelsPage({ initialPostId = null, onBack }: { initialPostId?: string | null; onBack?: () => void }) {
  const { user, feed, feedEnd, followState, autoplay, loopReels, openCreate, loadOlderPosts } = useSocial();
  const extras = useExtras();
  const [tab, setTab] = useState<"all" | "friends">("all");
  const feedRef = useRef<HTMLDivElement>(null);
  const reelRefs = useRef(new Map<string, HTMLElement>());
  const all = useMemo(() => {
    const hidden = new Set(extras.notInterested);
    const favorites = new Set(extras.favorites);
    const shown = feed.filter((post) => post.kind === "reel" && (post.authorId === user.id || post.id === initialPostId || !hidden.has(post.id)));
    // Favourite people first, each part in the order it had.
    return [...shown.filter((post) => favorites.has(post.authorId)), ...shown.filter((post) => !favorites.has(post.authorId))];
  }, [feed, user.id, initialPostId, extras.notInterested, extras.favorites]);
  const friends = all.filter((post) => followState(post.authorId) === "following" || (post.authorId !== user.id && post.connectionStatus === "connected"));
  const reels = tab === "all" ? all : friends;
  const [activeId, setActiveId] = useState(initialPostId ?? lastReelId);
  const active = reels.some((post) => post.id === activeId) ? activeId : reels[0]?.id ?? "";

  useLayoutEffect(() => {
    const feedElement = feedRef.current;
    const reel = reelRefs.current.get(active);
    if (feedElement && reel) feedElement.scrollTop += reel.getBoundingClientRect().top - feedElement.getBoundingClientRect().top;
  }, [initialPostId, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active) lastReelId = active; }, [active]);

  // The reel that fills more than half of the screen is the one that plays. The browser tells when that changes, so
  // scrolling does not make the page measure itself at every step.
  useEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const watch = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.reelId;
        if (id && entry.isIntersecting && entry.intersectionRatio >= 0.5) setActiveId(id);
      }
    }, { root, threshold: [0.5] });
    root.querySelectorAll(":scope > [data-reel-id]").forEach((reel) => watch.observe(reel));
    return () => watch.disconnect();
  }, [tab, reels.length]);
  // A keyboard's volume keys belong to the reel, as long as nothing lies over it.
  useEffect(() => {
    const press = (event: KeyboardEvent) => { if (!event.repeat && !isCovered()) soundKey(event.key); };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  const scrollBy = (step: number) => feedRef.current?.scrollBy({ top: step * (feedRef.current.clientHeight || window.innerHeight), behavior: "smooth" });
  const showNext = useCallback(() => feedRef.current?.scrollBy({ top: feedRef.current.clientHeight || window.innerHeight, behavior: "smooth" }), []);
  const activeAt = reels.findIndex((post) => post.id === active);
  // Older reels are asked for before the last one is reached.
  useEffect(() => { if (feedEnd && activeAt >= reels.length - 4) void loadOlderPosts().catch(() => undefined); }, [feedEnd, activeAt, reels.length, loadOlderPosts]);

  return <section className="page-section feed-page reels-mode">
    <div className="reel-viewer-backdrop reel-page-mode" role="region" aria-label={t("Reels feed")}>
      <header className="so-reel-head">
        {onBack
          ? <button type="button" className="so-icon" aria-label={t("Back")} onClick={onBack}><Glyph name="back" size={26} /></button>
          : <button type="button" className="so-icon" aria-label={t("Create a reel")} onClick={() => openCreate("reel")}><Glyph name="plus" size={26} /></button>}
        <div role="tablist" aria-label={t("Reels to show")}>
          <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>{t("Reels")}</button>
          <button type="button" role="tab" aria-selected={tab === "friends"} onClick={() => setTab("friends")}>{t("Friends")}</button>
        </div>
      </header>
      {reels.length > 0
        ? <div className="reel-viewer-feed" key={tab} ref={feedRef} tabIndex={0} aria-label={t("Scroll through reels")} onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          scrollBy(event.key === "ArrowDown" ? 1 : -1);
        }}>
          {/* Only the reel on the screen and its neighbours are drawn, and only the next one loads its video ahead. */}
          {reels.map((post, index) => <div key={post.id} ref={(element) => { if (element) reelRefs.current.set(post.id, element); else reelRefs.current.delete(post.id); }} data-reel-id={post.id} data-post-id={post.id}>
            {Math.abs(index - activeAt) <= 1
              ? <ReelCard post={post} isActive={index === activeAt} near={index === activeAt + 1} autoplayReels={autoplay} loopReels={loopReels} onEnded={showNext} />
              : <section className="reel-viewer-item" aria-label={t("Reel by {authorName}", { authorName: post.authorName })} />}
          </div>)}
        </div>
        : <div className="so-empty so-reel-empty"><span><Glyph name={tab === "friends" ? "users" : "reels"} size={38} /></span>
          {tab === "friends"
            ? <><p>{t("You're all caught up with reels from your friends.")}</p><button type="button" className="so-link" onClick={() => setTab("all")}>{t("See more reels")}</button></>
            : <><strong>{t("No reels yet")}</strong><p>{t("Share a video and it will appear here.")}</p><button type="button" className="so-primary" onClick={() => openCreate("reel")}>{t("Create your first reel")}</button></>}
        </div>}
    </div>
  </section>;
}
