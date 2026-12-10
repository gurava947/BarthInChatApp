// Reels: full-screen videos that scroll one by one, with everyone's reels or only your friends'.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "../Icon";
import { Glyph } from "../Social/Glyph";
import { FaceButton, FollowButton, compact, errorText, useSocial } from "../Social/context";
import { usePostSheets } from "../Social/PostSheets";
import { useFeedMuted } from "../Social/PostCard";
import type { FeedPost } from "../../types";
import { useExtras } from "../../services/extras";
import { usePrefs } from "../../utils/prefs";
import "./Features.css";

/** Where the person was, so coming back from a profile or another tab continues there. */
let lastReelId = "";

function ReelCard({ post, isActive, autoplayReels, loopReels, onEnded }: { post: FeedPost; isActive: boolean; autoplayReels: boolean; loopReels: boolean; onEnded: () => void }) {
  const { reelsAutoScroll } = usePrefs();
  const { react, notify, openProfile, followState } = useSocial();
  const sheets = usePostSheets();
  const videoRef = useRef<HTMLVideoElement>(null);
  const pointerStart = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const tapTimer = useRef<number | null>(null);
  const holdTimer = useRef<number | null>(null);
  const holding = useRef<"" | "pause" | "fast">("");
  const [hold, setHold] = useState<"" | "pause" | "fast">("");
  const [flash, setFlash] = useState<{ kind: "play" | "pause" | "back" | "forward"; key: number } | null>(null);
  const likeBusyRef = useRef(false);
  const heartTimer = useRef<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  // Upright videos fill the phone screen; wide ones keep their full picture.
  const [tall, setTall] = useState(false);
  const [muted, setMuted] = useFeedMuted();
  const [captionOpen, setCaptionOpen] = useState(false);
  const mine = followState(post.authorId) === "self";
  const [likeBusy, setLikeBusy] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [playbackMessage, setPlaybackMessage] = useState("");
  const [playbackTime, setPlaybackTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);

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
    void video.play()
      .then(() => { setIsPlaying(true); setPlaybackMessage(""); })
      // Browsers may refuse sound before the first tap: start silently instead.
      .catch(() => { video.muted = true; return video.play().then(() => { setIsPlaying(true); setPlaybackMessage(""); }); })
      .catch(() => { setIsPlaying(false); if (video.isConnected) setPlaybackMessage("Tap to start this reel."); });
  }, [autoplayReels, isActive, post.media?.url]);

  useEffect(() => () => {
    if (heartTimer.current !== null) window.clearTimeout(heartTimer.current);
    if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
  }, []);

  const updateLike = async (active: boolean) => {
    if (likeBusyRef.current || post.liked === active) return;
    likeBusyRef.current = true;
    setLikeBusy(true);
    try {
      await react(post.id, "like", active);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not update this reel's like.");
    } finally {
      likeBusyRef.current = false;
      setLikeBusy(false);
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
      navigator.vibrate?.(12);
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
        .catch(() => { setIsPlaying(false); setPlaybackMessage("Tap to start this reel."); });
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const act = (action: "repost" | "save", active: boolean) => void react(post.id, action, active).catch((cause: unknown) => notify(errorText(cause)));
  const isVideo = post.media?.mimeType.startsWith("video/");
  return <section className={`reel-viewer-item${hold === "pause" ? " is-holding" : ""}`} aria-label={`Reel by ${post.authorName}`}>
    <div className="reel-viewer-frame">
      <div className="reel-viewer-media-area" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={() => { pointerStart.current = null; lastTap.current = null; endHold(); }} onContextMenu={(event) => event.preventDefault()}>
        {post.media && isVideo && <video
          ref={videoRef}
          className={`reel-viewer-media${tall ? " is-tall" : ""}`}
          src={post.media.url}
          muted={muted}
          loop={loopReels && !reelsAutoScroll}
          onEnded={() => { if (reelsAutoScroll) onEnded(); }}
          playsInline
          preload={isActive ? "auto" : "metadata"}
          aria-label={`${post.authorName}'s reel`}
          onLoadedMetadata={(event) => {
            setPlaybackDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
            setTall(event.currentTarget.videoHeight >= event.currentTarget.videoWidth * 1.5);
          }}
          onTimeUpdate={(event) => setPlaybackTime(event.currentTarget.currentTime)}
          onPlay={() => { setIsPlaying(true); setPlaybackMessage(""); }}
          onPause={() => setIsPlaying(false)}
          onError={() => setPlaybackMessage("This reel could not be loaded.")}
        />}
        {post.media?.mimeType.startsWith("image/") && <img className="reel-viewer-media" src={post.media.url} alt={post.caption || `${post.authorName}'s reel`} />}
        {!post.media && <div className="reel-viewer-unavailable">This reel has no media.</div>}
        {heartBurst && <span className="reel-viewer-heart-burst" aria-hidden="true"><Glyph name="heart" size={96} filled /></span>}
        {flash && <span key={flash.key} className={`reel-gesture-flash is-${flash.kind}`} aria-hidden="true">{flash.kind === "back" ? "« 5s" : flash.kind === "forward" ? "5s »" : <Icon name={flash.kind} size={40} />}</span>}
        {hold === "fast" && <span className="reel-speed-badge" aria-live="polite">2× speed</span>}
      </div>
      <div className="reel-viewer-gradient" aria-hidden="true" />
      {isVideo && playbackDuration > 0 && <div className="reel-time-range-wrap" onPointerDown={(event) => event.stopPropagation()}>
        <input className="reel-time-range" type="range" min="0" max={playbackDuration} step="0.01" value={Math.min(playbackTime, playbackDuration)} style={{ "--played": `${Math.min(100, (playbackTime / playbackDuration) * 100)}%` } as CSSProperties} onChange={(event) => {
          const nextTime = Number(event.currentTarget.value);
          setPlaybackTime(nextTime);
          if (videoRef.current) videoRef.current.currentTime = nextTime;
        }} aria-label="Reel playback position" />
      </div>}
      {isVideo && <button type="button" className="so-reel-mute" aria-label={muted ? "Unmute reel" : "Mute reel"} aria-pressed={!muted} onClick={() => setMuted(!muted)}><Glyph name={muted ? "mute" : "sound"} size={18} /></button>}
      <div className="so-reel-actions reel-viewer-actions" aria-label="Reel actions">
        <button type="button" className="visually-hidden" aria-label={isPlaying ? "Pause reel" : "Play reel"} onClick={togglePlayback} />
        <button type="button" className={`so-reel-action${post.liked ? " is-liked" : ""}`} aria-label={post.liked ? "Unlike reel" : "Like reel"} aria-pressed={post.liked} disabled={likeBusy} onClick={() => void updateLike(!post.liked)}><Glyph name="heart" size={28} filled={post.liked} /><span>{compact(post.likeCount)}</span></button>
        <button type="button" className="so-reel-action" aria-label={`View ${post.commentCount} comments`} onClick={() => sheets.comments(post)}><Glyph name="comment" size={28} /><span>{compact(post.commentCount)}</span></button>
        <button type="button" className={`so-reel-action${post.reposted ? " is-on" : ""}`} aria-label={post.reposted ? "Undo repost" : "Repost reel"} aria-pressed={post.reposted} onClick={() => act("repost", !post.reposted)}><Glyph name="repost" size={28} />{post.repostCount > 0 && <span>{compact(post.repostCount)}</span>}</button>
        <button type="button" className="so-reel-action" aria-label={`Share reel by ${post.authorName}`} onClick={() => sheets.share(post)}><Glyph name="send" size={28} /></button>
        <button type="button" className="so-reel-action" aria-label={post.saved ? "Unsave reel" : "Save reel"} aria-pressed={post.saved} onClick={() => { act("save", !post.saved); if (!post.saved) sheets.save(post); }}><Glyph name="save" size={28} filled={post.saved} /></button>
        <button type="button" className="so-reel-action" aria-label="More options for this reel" onClick={() => sheets.more(post)}><Glyph name="lines" size={28} /></button>
      </div>
      <div className="so-reel-info">
        <div className="so-reel-author">
          <FaceButton id={post.authorId} name={post.authorName} size={36} />
          <button type="button" onClick={() => openProfile(post.authorId)}><strong>{post.authorName}</strong><small><Glyph name="music" size={11} />Original audio</small></button>
          {!mine && <FollowButton id={post.authorId} name={post.authorName} className="is-outline" />}
        </div>
        {post.caption && <button type="button" className={`so-reel-caption${captionOpen ? " is-open" : ""}`} onClick={() => setCaptionOpen((open) => !open)}>{post.caption}</button>}
        {playbackMessage && <span className="reel-viewer-playback-message" role="status">{playbackMessage}</span>}
      </div>
    </div>
  </section>;
}

export function ReelsPage({ initialPostId = null, onBack }: { initialPostId?: string | null; onBack?: () => void }) {
  const { user, feed, followState, autoplay, loopReels, openCreate } = useSocial();
  const extras = useExtras();
  const [tab, setTab] = useState<"all" | "friends">("all");
  const feedRef = useRef<HTMLDivElement>(null);
  const reelRefs = useRef(new Map<string, HTMLElement>());
  const all = feed
    .filter((post) => post.kind === "reel" && (post.authorId === user.id || post.id === initialPostId || !extras.notInterested.includes(post.id)))
    .map((post, index) => ({ post, index, rank: extras.favorites.includes(post.authorId) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.post);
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

  const updateActive = () => {
    const element = feedRef.current;
    if (!element || !element.clientHeight) return;
    const index = Math.max(0, Math.min(reels.length - 1, Math.round(element.scrollTop / element.clientHeight)));
    if (reels[index]) setActiveId(reels[index].id);
  };
  const scrollBy = (step: number) => feedRef.current?.scrollBy({ top: step * (feedRef.current.clientHeight || window.innerHeight), behavior: "smooth" });

  return <section className="page-section feed-page reels-mode">
    <div className="reel-viewer-backdrop reel-page-mode" role="region" aria-label="Reels feed">
      <header className="so-reel-head">
        {onBack
          ? <button type="button" className="so-icon" aria-label="Back" onClick={onBack}><Glyph name="back" size={26} /></button>
          : <button type="button" className="so-icon" aria-label="Create a reel" onClick={() => openCreate("reel")}><Glyph name="plus" size={26} /></button>}
        <div role="tablist" aria-label="Reels to show">
          <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>Reels</button>
          <button type="button" role="tab" aria-selected={tab === "friends"} onClick={() => setTab("friends")}>Friends</button>
        </div>
      </header>
      {reels.length > 0
        ? <div className="reel-viewer-feed" key={tab} ref={feedRef} tabIndex={0} aria-label="Scroll through reels" onScroll={updateActive} onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          scrollBy(event.key === "ArrowDown" ? 1 : -1);
        }}>
          {reels.map((post) => <div key={post.id} ref={(element) => { if (element) reelRefs.current.set(post.id, element); else reelRefs.current.delete(post.id); }} data-reel-id={post.id} data-post-id={post.id}>
            <ReelCard post={post} isActive={active === post.id} autoplayReels={autoplay} loopReels={loopReels} onEnded={() => scrollBy(1)} />
          </div>)}
        </div>
        : <div className="so-empty so-reel-empty"><span><Glyph name={tab === "friends" ? "users" : "reels"} size={38} /></span>
          {tab === "friends"
            ? <><p>You're all caught up with reels from your friends.</p><button type="button" className="so-link" onClick={() => setTab("all")}>See more reels</button></>
            : <><strong>No reels yet</strong><p>Share a video and it will appear here.</p><button type="button" className="so-primary" onClick={() => openCreate("reel")}>Create your first reel</button></>}
        </div>}
    </div>
  </section>;
}
