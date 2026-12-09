import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, FormEvent, PointerEvent as ReactPointerEvent } from "react";
import { Avatar } from "../Avatar";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { Chat, FeedComment, FeedPost } from "../../types";
import { cropImageFile, getImageCropGeometry } from "../../utils/cropImage";
import type { ImageCropAspect, ImageCropSettings } from "../../utils/cropImage";
import "./Features.css";
import { Sheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { hasHiddenWord, saveExtras, toggleInList, useExtras } from "../../services/extras";
import { setPrefs, usePrefs } from "../../utils/prefs";

const reelReportReasons = ["Spam", "Violence", "Scam or fraud", "Illegal adult content", "Copyright", "I don't like it", "Other"];

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function formatCount(count: number) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(count);
}

function authorAction(post: FeedPost, userId: string) {
  if (post.authorId === userId || post.connectionStatus === "connected") return null;
  if (post.connectionStatus === "outgoing") return "Requested";
  if (post.connectionStatus === "incoming") return "Request received";
  return "Connect";
}

function FeedCard({ post, userId, onLike, onSave, onRepost, onOpenComments, onShare, onConnect, onEdit, onDelete, onOpenReel, onOpenProfile }: {
  post: FeedPost;
  userId: string;
  onLike: (id: string, active: boolean) => Promise<void>;
  onSave: (id: string, active: boolean) => void;
  onRepost: (id: string, active: boolean) => void;
  onOpenComments: (post: FeedPost) => void;
  onShare: (post: FeedPost) => void;
  onConnect: (authorId: string) => void;
  onEdit: (post: FeedPost) => void;
  onDelete: (postId: string) => void;
  onOpenReel: (post: FeedPost) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const action = authorAction(post, userId);
  const [likeBusy, setLikeBusy] = useState(false);
  const likeBusyRef = useRef(false);
  const lastLikeClickAt = useRef(0);
  const toggleLike = async () => {
    const now = Date.now();
    if (likeBusyRef.current || now - lastLikeClickAt.current < 400) return;
    lastLikeClickAt.current = now;
    likeBusyRef.current = true;
    setLikeBusy(true);
    try {
      await onLike(post.id, !post.liked);
    } finally {
      likeBusyRef.current = false;
      setLikeBusy(false);
    }
  };
  return <article className={`feed-post-card${post.kind === "reel" ? " is-reel" : " is-post"}`} data-post-id={post.id}>
    <header className="feed-post-header">
      <ProfileAvatarButton userId={post.authorId} name={post.authorName} initials={initials(post.authorName)} bg="#e2f3e8" fg="#159b62" onOpenProfile={onOpenProfile} />
      <span className="feed-post-author"><strong>{post.authorName}</strong><small>{new Date(post.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small></span>
      {action && <button className={`feed-connect-button${action !== "Connect" ? " is-pending" : ""}`} type="button" disabled={action !== "Connect"} onClick={() => onConnect(post.authorId)}>{action}</button>}
      <span className="feed-type-pill">{post.kind === "reel" ? "REEL" : "POST"}</span>
      {post.authorId === userId && <><button className="feed-edit-button" type="button" aria-label="Edit your post caption" onClick={() => onEdit(post)}><Icon name="edit" size={17} /></button><button className="feed-delete-button" type="button" aria-label="Delete your post" onClick={() => onDelete(post.id)}><Icon name="delete" size={18} /></button></>}
    </header>
    <div className="feed-post-body">
      {post.media?.mimeType.startsWith("video/") && (post.kind === "reel"
        ? <button className="feed-reel-preview" type="button" aria-label={`Open ${post.authorName}'s reel`} onClick={() => onOpenReel(post)}>
          <video className="feed-post-media" src={post.media.url} muted playsInline preload="metadata" aria-hidden="true" />
          <span className="feed-reel-open-indicator"><Icon name="play" size={28} /></span>
        </button>
        : <video className="feed-post-media" src={post.media.url} controls playsInline preload="metadata" aria-label={`${post.authorName}'s ${post.kind}`} />)}
      {post.media?.mimeType.startsWith("image/") && <img className="feed-post-media" src={post.media.url} alt={post.caption || `${post.authorName}'s post`} loading="lazy" />}
      {post.caption && <p className="feed-post-caption">{post.caption}</p>}
      {!post.media && post.kind === "post" && <div className="feed-text-post">{post.caption}</div>}
    </div>
    <div className="feed-post-actions">
      <button type="button" className={post.liked ? "is-liked" : ""} aria-label={post.liked ? "Unlike post" : "Like post"} aria-pressed={post.liked} disabled={likeBusy} onClick={() => void toggleLike()}><Icon name="heart" size={20} /><span>{post.likeCount}</span></button>
      <button type="button" aria-label={`View ${post.commentCount} comments`} onClick={() => onOpenComments(post)}><Icon name="chat" size={20} /><span>{post.commentCount}</span></button>
      <button type="button" className={post.reposted ? "is-selected" : ""} aria-label={post.reposted ? "Undo repost" : "Repost"} aria-pressed={post.reposted} onClick={() => onRepost(post.id, !post.reposted)}><Icon name="repost" size={20} /><span>{post.repostCount || ""}</span></button>
      <button type="button" aria-label={`Share ${post.kind} by ${post.authorName}`} onClick={() => onShare(post)}><Icon name="share" size={20} /></button>
      <button type="button" className={post.saved ? "is-selected" : ""} aria-pressed={post.saved} onClick={() => onSave(post.id, !post.saved)} aria-label={post.saved ? "Unsave post" : "Save post"}><Icon name="bookmark" size={20} /></button>
    </div>
  </article>;
}

function ReelViewerCard({ post, userId, isActive, autoplayReels, loopReels, onLike, onSave, onOpenComments, onShare, onConnect, onEdit, onOpenProfile, notify, onMore, onEnded }: {
  post: FeedPost;
  userId: string;
  isActive: boolean;
  autoplayReels: boolean;
  loopReels: boolean;
  onLike: (id: string, active: boolean) => Promise<void>;
  onSave: (id: string, active: boolean) => void;
  onOpenComments: (post: FeedPost) => void;
  onShare: (post: FeedPost) => void;
  onConnect: (authorId: string) => Promise<void>;
  onEdit: (post: FeedPost) => void;
  onOpenProfile: (userId: string) => void;
  notify: (message: string) => void;
  onMore: (post: FeedPost) => void;
  onEnded: () => void;
}) {
  const { reelsAutoScroll } = usePrefs();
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
  const [muted, setMuted] = useState(true);
  const [likeBusy, setLikeBusy] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [playbackMessage, setPlaybackMessage] = useState("");
  const [playbackTime, setPlaybackTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const followAction = authorAction(post, userId);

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
      .catch(() => { setIsPlaying(false); setPlaybackMessage("Tap play to start this reel."); });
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
      await onLike(post.id, active);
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
    if (event.target instanceof Element && event.target.closest("button")) {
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
    if (!start || (event.target instanceof Element && event.target.closest("button"))) {
      lastTap.current = null;
      return;
    }
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    // Swipe left on a reel opens the author's profile.
    if (dx < -70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      lastTap.current = null;
      onOpenProfile(post.authorId);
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
        .catch(() => { setIsPlaying(false); setPlaybackMessage("Tap play to start this reel."); });
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  return <section className={`reel-viewer-item${hold === "pause" ? " is-holding" : ""}`} aria-label={`Reel by ${post.authorName}`}>
    <div className="reel-viewer-frame">
      <div className="reel-viewer-media-area" onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={() => { pointerStart.current = null; lastTap.current = null; endHold(); }} onContextMenu={(event) => event.preventDefault()}>
        {post.media?.mimeType.startsWith("video/") && <video
          ref={videoRef}
          className="reel-viewer-media"
          src={post.media.url}
          muted={muted}
          loop={loopReels && !reelsAutoScroll}
          onEnded={() => { if (reelsAutoScroll) onEnded(); }}
          playsInline
          preload="metadata"
          aria-label={`${post.authorName}'s reel`}
          onLoadedMetadata={(event) => setPlaybackDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
          onTimeUpdate={(event) => setPlaybackTime(event.currentTarget.currentTime)}
          onPlay={() => { setIsPlaying(true); setPlaybackMessage(""); }}
          onPause={() => setIsPlaying(false)}
          onError={() => setPlaybackMessage("This reel could not be loaded.")}
        />}
        {post.media?.mimeType.startsWith("image/") && <img className="reel-viewer-media" src={post.media.url} alt={post.caption || `${post.authorName}'s reel`} />}
        {!post.media && <div className="reel-viewer-unavailable">This reel has no media.</div>}
        {heartBurst && <span className="reel-viewer-heart-burst" aria-hidden="true"><Icon name="heart" size={88} /></span>}
        {flash && <span key={flash.key} className={`reel-gesture-flash is-${flash.kind}`} aria-hidden="true">{flash.kind === "back" ? "« 5s" : flash.kind === "forward" ? "5s »" : <Icon name={flash.kind} size={40} />}</span>}
        {hold === "fast" && <span className="reel-speed-badge" aria-live="polite">2× speed</span>}
      </div>
      <div className="reel-viewer-gradient" aria-hidden="true" />
      {post.media?.mimeType.startsWith("video/") && playbackDuration > 0 && <div className="reel-time-range-wrap" onPointerDown={(event) => event.stopPropagation()}>
        <input className="reel-time-range" type="range" min="0" max={playbackDuration} step="0.01" value={Math.min(playbackTime, playbackDuration)} style={{ "--played": `${Math.min(100, (playbackTime / playbackDuration) * 100)}%` } as CSSProperties} onChange={(event) => {
          const nextTime = Number(event.currentTarget.value);
          setPlaybackTime(nextTime);
          if (videoRef.current) videoRef.current.currentTime = nextTime;
        }} aria-label="Reel playback position" />
      </div>}
      <div className="reel-viewer-author">
        <ProfileAvatarButton userId={post.authorId} name={post.authorName} initials={initials(post.authorName)} bg="#e2f3e8" fg="#159b62" className="mini-avatar-link" avatarClassName="mini-avatar" onOpenProfile={onOpenProfile} />
        <span><strong>{post.authorName}</strong><small>{new Date(post.createdAt).toLocaleDateString([], { month: "short", day: "numeric" })}</small></span>
        {followAction && <button type="button" className="reel-follow-button" disabled={followAction !== "Connect"} onClick={() => void onConnect(post.authorId).catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not send the connection request."))}>{followAction === "Connect" ? "Follow" : followAction}</button>}
      </div>
      <div className="reel-viewer-actions" aria-label="Reel actions">
        <button type="button" className="reel-viewer-action" aria-label={isPlaying ? "Pause reel" : "Play reel"} aria-pressed={isPlaying} onClick={togglePlayback}><Icon name={isPlaying ? "pause" : "play"} size={27} /></button>
        {post.media?.mimeType.startsWith("video/") && <button type="button" className="reel-viewer-action" aria-label={muted ? "Unmute reel" : "Mute reel"} aria-pressed={!muted} onClick={() => setMuted((value) => !value)}><Icon name={muted ? "volumeOff" : "volumeUp"} size={24} /></button>}
        <button type="button" className={`reel-viewer-action reel-viewer-like${post.liked ? " is-liked" : ""}`} aria-label={post.liked ? "Unlike reel" : "Like reel"} aria-pressed={post.liked} disabled={likeBusy} onClick={() => void updateLike(!post.liked)}><Icon name="heart" size={28} /><span>{formatCount(post.likeCount)}</span></button>
        <button type="button" className="reel-viewer-action" aria-label={`View ${post.commentCount} comments`} onClick={() => onOpenComments(post)}><Icon name="chat" size={25} /><span>{formatCount(post.commentCount)}</span></button>
        <button type="button" className="reel-viewer-action" aria-label={`Share reel by ${post.authorName}`} onClick={() => onShare(post)}><Icon name="share" size={24} /></button>
        <button type="button" className={`reel-viewer-action${post.saved ? " is-saved" : ""}`} aria-label={post.saved ? "Unsave reel" : "Save reel"} aria-pressed={post.saved} onClick={() => onSave(post.id, !post.saved)}><Icon name="bookmark" size={24} /></button>
        <button type="button" className="reel-viewer-action" aria-label="More options for this reel" onClick={() => onMore(post)}><Icon name="moreVertical" size={24} /></button>
        {post.authorId === userId && <button type="button" className="reel-viewer-action feed-owner-edit" aria-label="Edit your reel caption" onClick={() => onEdit(post)}><Icon name="edit" size={22} /><span>Edit</span></button>}
      </div>
      <div className="reel-viewer-caption">
        {post.caption && <p>{post.caption}</p>}
        <span className="reel-audio-label"><Icon name="movie" size={14} /> Original audio · {post.authorName}</span>
        {playbackMessage && <span className="reel-viewer-playback-message" role="status">{playbackMessage}</span>}
      </div>
    </div>
  </section>;
}

function ReelViewer({ reels, initialPostId, userId, autoplayReels, loopReels, onClose, onBrowsePosts, onCreateReel, onLike, onSave, onOpenComments, onShare, onConnect, onEdit, onOpenProfile, notify }: {
  reels: FeedPost[];
  initialPostId: string;
  userId: string;
  autoplayReels: boolean;
  loopReels: boolean;
  onClose: () => void;
  onBrowsePosts: () => void;
  onCreateReel: () => void;
  onLike: (id: string, active: boolean) => Promise<void>;
  onSave: (id: string, active: boolean) => void;
  onOpenComments: (post: FeedPost) => void;
  onShare: (post: FeedPost) => void;
  onConnect: (authorId: string) => Promise<void>;
  onEdit: (post: FeedPost) => void;
  onOpenProfile: (userId: string) => void;
  notify: (message: string) => void;
}) {
  const feedRef = useRef<HTMLDivElement>(null);
  const reelRefs = useRef(new Map<string, HTMLElement>());
  const [activeReelId, setActiveReelId] = useState(initialPostId);
  const [menuPost, setMenuPost] = useState<FeedPost | null>(null);
  const [reporting, setReporting] = useState(false);
  const prefs = usePrefs();
  const extras = useExtras();
  const nextReel = () => feedRef.current?.scrollBy({ top: feedRef.current.clientHeight || window.innerHeight, behavior: "smooth" });
  const closeMenu = () => { setMenuPost(null); setReporting(false); };
  const markInterest = (post: FeedPost, interested: boolean) => {
    closeMenu();
    const wanted = interested ? "interested" : "notInterested";
    const other = interested ? "notInterested" : "interested";
    void toggleInList(userId, other, post.id, false)
      .then(() => toggleInList(userId, wanted, post.id, true))
      .then(() => notify(interested ? "We'll show more reels like this." : "Got it. This reel is hidden."))
      .catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not save that."));
  };
  const report = (post: FeedPost, reason: string) => {
    closeMenu();
    void api.report(userId, `post:${post.id}`, reason, "")
      .then(() => notify("Thanks for reporting. We'll review this reel."))
      .catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not send the report."));
  };

  useLayoutEffect(() => {
    const feedElement = feedRef.current;
    const reelElement = reelRefs.current.get(initialPostId);
    if (!feedElement || !reelElement) return;
    const feedBounds = feedElement.getBoundingClientRect();
    const reelBounds = reelElement.getBoundingClientRect();
    feedElement.scrollTop += reelBounds.top - feedBounds.top;
    setActiveReelId(initialPostId);
  }, [initialPostId]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const updateActiveReel = () => {
    const feedElement = feedRef.current;
    if (!feedElement || !feedElement.clientHeight) return;
    const index = Math.max(0, Math.min(reels.length - 1, Math.round(feedElement.scrollTop / feedElement.clientHeight)));
    const nextId = reels[index]?.id;
    if (nextId) setActiveReelId((current) => current === nextId ? current : nextId);
  };

  return <div className="reel-viewer-backdrop reel-page-mode" role="region" aria-label="Reels feed">
    <header className="reel-page-header">
      <div className="reel-page-tabs"><strong>Reels</strong><button type="button" onClick={onBrowsePosts}>Posts</button></div>
      <button type="button" className="reel-create-button" onClick={onCreateReel}><Icon name="camera" size={19} /><span>Create</span></button>
    </header>
    <div className="reel-viewer-feed" ref={feedRef} tabIndex={0} aria-label="Scroll through reels" onScroll={updateActiveReel} onKeyDown={(event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      feedRef.current?.scrollBy({ top: (event.key === "ArrowDown" ? 1 : -1) * (feedRef.current.clientHeight || window.innerHeight), behavior: "smooth" });
    }}>
      {reels.map((post) => <div
        key={post.id}
        ref={(element) => {
          if (element) reelRefs.current.set(post.id, element);
          else reelRefs.current.delete(post.id);
        }}
        data-reel-id={post.id}
      >
        <ReelViewerCard post={post} userId={userId} isActive={activeReelId === post.id} autoplayReels={autoplayReels} loopReels={loopReels} onLike={onLike} onSave={(id, active) => void onSave(id, active)} onOpenComments={onOpenComments} onShare={onShare} onConnect={onConnect} onEdit={onEdit} onOpenProfile={onOpenProfile} notify={notify} onMore={setMenuPost} onEnded={nextReel} />
      </div>)}
    </div>
    {menuPost && <Sheet title={reporting ? "Why are you reporting this reel?" : "Reel options"} onClose={closeMenu}>
      {!reporting && <>
        {menuPost.authorId !== userId && <button type="button" className="tg-row" onClick={() => markInterest(menuPost, true)}><Icon name="heart" size={18} /><span>Interested</span>{extras.interested.includes(menuPost.id) && <Icon name="check" size={16} />}</button>}
        {menuPost.authorId !== userId && <button type="button" className="tg-row" onClick={() => markInterest(menuPost, false)}><Icon name="eye" size={18} /><span>Not interested</span></button>}
        <button type="button" className="tg-row" role="switch" aria-checked={prefs.reelsAutoScroll} onClick={() => setPrefs({ reelsAutoScroll: !prefs.reelsAutoScroll })}><Icon name="down" size={18} /><span>Auto scroll</span><small>{prefs.reelsAutoScroll ? "On" : "Off"}</small></button>
        {menuPost.authorId !== userId && <button type="button" className="tg-row is-danger" onClick={() => setReporting(true)}><Icon name="report" size={18} /><span>Report</span></button>}
      </>}
      {reporting && reelReportReasons.map((reason) => <button type="button" className="tg-row" key={reason} onClick={() => report(menuPost, reason)}><span>{reason}</span></button>)}
    </Sheet>}
  </div>;
}

export function ReelsPage({ feed, chats, userId, autoplayReels, loopReels, initialMode = "reels", initialPostId = null, onCreatePost, onUpdatePost, onShare, onLike, onSave, onRepost, onComment, onLoadComments, onConnect, onDeletePost, onOpenProfile, notify }: {
  feed: FeedPost[];
  chats: Chat[];
  userId: string;
  autoplayReels: boolean;
  loopReels: boolean;
  initialMode?: "reels" | "posts";
  initialPostId?: string | null;
  onCreatePost: (kind: "post" | "reel", file: File | null, caption: string) => Promise<void>;
  onUpdatePost: (postId: string, caption: string) => Promise<void>;
  onShare: (postId: string, contactId: string) => Promise<void>;
  onLike: (id: string, active: boolean) => Promise<void>;
  onSave: (id: string, active: boolean) => Promise<void>;
  onRepost: (id: string, active: boolean) => Promise<void>;
  onComment: (id: string, text: string) => Promise<FeedComment>;
  onLoadComments: (id: string) => Promise<FeedComment[]>;
  onConnect: (authorId: string) => Promise<void>;
  onDeletePost: (postId: string) => Promise<void>;
  onOpenProfile: (userId: string) => void;
  notify: (message: string) => void;
}) {
  const reelFileInput = useRef<HTMLInputElement>(null);
  const postFileInput = useRef<HTMLInputElement>(null);
  const [publishingReel, setPublishingReel] = useState(false);
  const [postComposerOpen, setPostComposerOpen] = useState(false);
  const [postCaption, setPostCaption] = useState("");
  const [postFile, setPostFile] = useState<File | null>(null);
  const [postPreviewUrl, setPostPreviewUrl] = useState("");
  const [postImageDimensions, setPostImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [postCrop, setPostCrop] = useState<ImageCropSettings>({ aspect: "square", zoom: 1, x: 0, y: 0 });
  const cropDrag = useRef<{ startX: number; startY: number; cropX: number; cropY: number; panX: number; panY: number } | null>(null);
  const [publishingPost, setPublishingPost] = useState(false);
  const [activeReelId, setActiveReelId] = useState<string | null>(initialPostId);
  const [feedMode, setFeedMode] = useState<"reels" | "posts">(initialMode);
  const [activeComments, setActiveComments] = useState<FeedPost | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [sharingPost, setSharingPost] = useState<FeedPost | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [editingPost, setEditingPost] = useState<FeedPost | null>(null);
  const [editCaption, setEditCaption] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const extras = useExtras();
  const reels = feed
    .filter((post) => post.kind === "reel" && (post.authorId === userId || !extras.notInterested.includes(post.id)))
    .map((post, index) => ({ post, index, rank: extras.favorites.includes(post.authorId) ? 0 : 1 }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.post);
  const [postFilter, setPostFilter] = useState("all");
  const [collectingPost, setCollectingPost] = useState<FeedPost | null>(null);
  const activeCollection = extras.collections.find((item) => item.id === postFilter);
  const posts = feed.filter((post) => post.kind === "post" && (postFilter === "all" || (postFilter === "saved" ? post.saved : Boolean(activeCollection?.postIds.includes(post.id)))));
  const toggleInCollection = (collectionId: string, postId: string) => {
    const collections = extras.collections.map((item) => item.id !== collectionId ? item : { ...item, postIds: item.postIds.includes(postId) ? item.postIds.filter((id) => id !== postId) : [...item.postIds, postId] });
    saveExtras(userId, { collections }).catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not update the collection."));
  };
  useEffect(() => {
    if (!postFile) {
      setPostPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(postFile);
    setPostPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [postFile]);
  const closeReelViewer = useCallback(() => { setActiveReelId(null); setFeedMode("posts"); }, []);
  const browsePosts = () => { setFeedMode("posts"); setActiveReelId(null); };
  const browseReels = () => { setFeedMode("reels"); setActiveReelId(reels[0]?.id ?? null); };
  const openEditPost = (post: FeedPost) => { setEditingPost(post); setEditCaption(post.caption); };

  const runAction = async (action: () => Promise<void>, successMessage?: string) => {
    try {
      await action();
      if (successMessage) notify(successMessage);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "The action could not be completed.");
    }
  };
  const beginPostCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!postFile || postFile.type === "image/gif" || !postImageDimensions) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const geometry = getImageCropGeometry(postImageDimensions.width, postImageDimensions.height, postCrop);
    cropDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      cropX: postCrop.x,
      cropY: postCrop.y,
      panX: (postImageDimensions.width - geometry.cropWidth) * event.currentTarget.clientWidth / geometry.cropWidth / 2,
      panY: (postImageDimensions.height - geometry.cropHeight) * event.currentTarget.clientHeight / geometry.cropHeight / 2,
    };
  };
  const updatePostCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = cropDrag.current;
    if (!drag) return;
    setPostCrop((current) => ({
      ...current,
      x: Math.max(-1, Math.min(1, drag.cropX - (event.clientX - drag.startX) / Math.max(1, drag.panX))),
      y: Math.max(-1, Math.min(1, drag.cropY - (event.clientY - drag.startY) / Math.max(1, drag.panY))),
    }));
  };
  const finishPostCropDrag = () => { cropDrag.current = null; };
  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeComments || !commentDraft.trim()) return;
    setCommentBusy(true);
    try {
      const newComment = await onComment(activeComments.id, commentDraft.trim());
      setCommentDraft("");
      setActiveComments((current) => current ? { ...current, commentCount: current.commentCount + 1, comments: [...(current.comments ?? []), newComment] } : current);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not add your comment.");
    } finally {
      setCommentBusy(false);
    }
  };
  const selectReelFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!selectedFile) return;
    if (!selectedFile.type.startsWith("video/")) {
      notify("Choose a video to create a reel.");
      return;
    }
    setPublishingReel(true);
    void onCreatePost("reel", selectedFile, "")
      .then(() => notify("Reel shared."))
      .catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not publish this reel."))
      .finally(() => setPublishingReel(false));
  };
  const chooseReelVideo = () => {
    if (publishingReel) return;
    if (reelFileInput.current) reelFileInput.current.value = "";
    reelFileInput.current?.click();
  };
  const choosePostImage = () => {
    if (!publishingPost) postFileInput.current?.click();
  };
  const selectPostImage = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!selectedFile) return;
    if (!selectedFile.type.startsWith("image/")) {
      notify("Choose an image for your post. Video posts are available as Reels.");
      return;
    }
    if (selectedFile.size > 25 * 1024 * 1024) {
      notify("Choose an image smaller than 25 MB.");
      return;
    }
    setPostImageDimensions(null);
    setPostCrop({ aspect: "square", zoom: 1, x: 0, y: 0 });
    setPostFile(selectedFile);
  };
  const submitPost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const caption = postCaption.trim();
    if ((!caption && !postFile) || publishingPost) return;
    setPublishingPost(true);
    try {
      const croppedFile = postFile ? await cropImageFile(postFile, postCrop) : null;
      await onCreatePost("post", croppedFile, caption);
      setPostComposerOpen(false);
      setPostCaption("");
      setPostFile(null);
      setPostCrop({ aspect: "square", zoom: 1, x: 0, y: 0 });
      notify("Post shared.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not publish this post.");
    } finally {
      setPublishingPost(false);
    }
  };
  const submitEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingPost || editBusy || (!editingPost.media && !editCaption.trim())) return;
    setEditBusy(true);
    try {
      await onUpdatePost(editingPost.id, editCaption.trim());
      setEditingPost(null);
      notify("Caption updated.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not update this caption.");
    } finally {
      setEditBusy(false);
    }
  };
  const openComments = async (post: FeedPost) => {
    setActiveComments({ ...post, comments: [] });
    setCommentsLoading(true);
    try {
      const comments = await onLoadComments(post.id);
      setActiveComments((current) => current?.id === post.id ? { ...current, comments } : current);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not load comments.");
    } finally {
      setCommentsLoading(false);
    }
  };
  const sharePost = async (chat: Chat) => {
    if (!sharingPost || shareBusy) return;
    setShareBusy(true);
    try {
      await onShare(sharingPost.id, chat.id);
      setSharingPost(null);
      notify(`Shared with ${chat.name}.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not share this post.");
    } finally {
      setShareBusy(false);
    }
  };

  return <section className={`page-section feed-page${feedMode === "reels" ? " reels-mode" : " posts-mode"}`}>
    <input ref={reelFileInput} className="visually-hidden" type="file" accept="video/*" onChange={selectReelFile} tabIndex={-1} aria-hidden="true" />
    <input ref={postFileInput} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={selectPostImage} tabIndex={-1} aria-hidden="true" />
    {feedMode === "posts" && <div className="reel-posts-header"><div className="reel-page-tabs"><button type="button" onClick={browseReels}>Reels</button><strong>Posts</strong></div><div className="feed-create-actions"><button className="reel-create-button" type="button" disabled={publishingPost} onClick={() => setPostComposerOpen(true)}><Icon name="plus" size={18} /><span>Create post</span></button><button className="reel-create-button" type="button" disabled={publishingReel} onClick={chooseReelVideo}><Icon name="camera" size={19} /><span>{publishingReel ? "Publishing…" : "Create reel"}</span></button></div></div>}
    {feedMode === "posts" && <div className="feed-layout"><div className="reels-feed" aria-label="Posts">
      <div className="post-filter-chips" role="tablist" aria-label="Show posts">
        {[["all", "All"], ["saved", "Saved"], ...extras.collections.map((item) => [item.id, item.name])].map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={postFilter === id} onClick={() => setPostFilter(id)}>{label}</button>)}
      </div>
      {posts.length
        ? posts.map((post) => <FeedCard key={post.id} post={post} userId={userId} onLike={(id, active) => runAction(() => onLike(id, active))} onSave={(id, active) => { void runAction(() => onSave(id, active)); const target = posts.find((item) => item.id === id); if (active && target && extras.collections.length) setCollectingPost(target); }} onRepost={(id, active) => void runAction(() => onRepost(id, active))} onOpenComments={(postToOpen) => void openComments(postToOpen)} onShare={setSharingPost} onConnect={(id) => void runAction(() => onConnect(id), "Connection request sent.")} onEdit={openEditPost} onDelete={(id) => void runAction(() => onDeletePost(id))} onOpenReel={(postToOpen) => { setFeedMode("reels"); setActiveReelId(postToOpen.id); }} onOpenProfile={onOpenProfile} />)
        : postFilter !== "all" ? <div className="feed-empty-state reels-empty-state" role="status"><span className="empty-search-icon"><Icon name="bookmark" size={22} /></span><strong>Nothing here yet</strong><p>{postFilter === "saved" ? "Tap the bookmark on a post to save it." : "Save a post, then add it to this collection."}</p></div>
        : <div className="feed-empty-state reels-empty-state" role="status"><span className="empty-search-icon"><Icon name="image" size={22} /></span><strong>No posts yet</strong><p>Share a photo or a thought to start your feed.</p><button className="primary-button" type="button" onClick={() => setPostComposerOpen(true)}><Icon name="plus" size={17} />Create your first post</button></div>}
    </div></div>}
    {collectingPost && <Sheet title="Add to collection" onClose={() => setCollectingPost(null)}>
      {extras.collections.map((item) => <button type="button" className="tg-row" key={item.id} role="switch" aria-checked={item.postIds.includes(collectingPost.id)} onClick={() => toggleInCollection(item.id, collectingPost.id)}><Icon name="folder" size={18} /><span>{item.name}</span>{item.postIds.includes(collectingPost.id) && <Icon name="check" size={16} />}</button>)}
      <p className="tg-hint">Saved. Create more collections in Settings › Saved collections.</p>
    </Sheet>}

    {feedMode === "reels" && reels.length > 0 && <ReelViewer
      reels={reels}
      initialPostId={activeReelId ?? reels[0].id}
      userId={userId}
      autoplayReels={autoplayReels}
      loopReels={loopReels}
      onClose={closeReelViewer}
      onBrowsePosts={browsePosts}
      onCreateReel={chooseReelVideo}
      onEdit={openEditPost}
      onLike={onLike}
      onSave={(id, active) => void runAction(() => onSave(id, active))}
      onOpenComments={(postToOpen) => void openComments(postToOpen)}
      onShare={setSharingPost}
      onConnect={onConnect}
      onOpenProfile={onOpenProfile}
      notify={notify}
    />}

    {feedMode === "reels" && reels.length === 0 && <div className="reel-page-empty"><div className="reel-page-header"><div className="reel-page-tabs"><strong>Reels</strong><button type="button" onClick={browsePosts}>Posts</button></div><button type="button" className="reel-create-button" disabled={publishingReel} onClick={chooseReelVideo}><Icon name="camera" size={19} /><span>{publishingReel ? "Publishing…" : "Create"}</span></button></div><div className="reel-empty-content"><span className="reel-empty-icon"><Icon name="movie" size={35} /></span><strong>No reels yet</strong><p>Share a video and it will appear here.</p><button type="button" className="reel-empty-cta" disabled={publishingReel} onClick={chooseReelVideo}>{publishingReel ? "Publishing…" : "Create your first reel"}</button></div></div>}

    {postComposerOpen && <div className="feed-modal-backdrop" onClick={() => !publishingPost && setPostComposerOpen(false)}>
      <form className="feed-composer-modal" role="dialog" aria-modal="true" aria-labelledby="post-composer-title" onSubmit={(event) => void submitPost(event)} onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">SHARE A MOMENT</div><h2 id="post-composer-title">Create post</h2></div><button className="icon-button" type="button" disabled={publishingPost} aria-label="Close post composer" onClick={() => setPostComposerOpen(false)}><Icon name="close" /></button></div>
        {postPreviewUrl ? <div className="feed-image-crop-editor">
          <div className={`feed-image-crop-window aspect-${postCrop.aspect}${postFile?.type === "image/gif" ? " is-static" : ""}`} onPointerDown={beginPostCropDrag} onPointerMove={updatePostCropDrag} onPointerUp={finishPostCropDrag} onPointerCancel={finishPostCropDrag}>
            <img src={postPreviewUrl} alt="Selected post crop preview" draggable={false} onLoad={(event) => setPostImageDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={postFile?.type === "image/gif" ? { position: "relative", width: "100%", height: "100%", left: "auto", top: "auto", objectFit: "contain" } : postImageDimensions ? getImageCropGeometry(postImageDimensions.width, postImageDimensions.height, postCrop).previewStyle : { display: "none" }} />
          </div>
          {postFile?.type === "image/gif" ? <p className="feed-crop-hint">Animated GIFs keep their original framing.</p> : <>
            <div className="feed-crop-aspects" role="group" aria-label="Image crop shape">
              {(["square", "portrait", "landscape"] as ImageCropAspect[]).map((aspect) => <button key={aspect} type="button" className={postCrop.aspect === aspect ? "is-selected" : ""} aria-pressed={postCrop.aspect === aspect} disabled={publishingPost} onClick={() => setPostCrop((current) => ({ ...current, aspect }))}>{aspect === "square" ? "Square" : aspect === "portrait" ? "Portrait" : "Landscape"}</button>)}
            </div>
            <label className="feed-crop-control">Zoom <input type="range" min="1" max="3" step="0.05" value={postCrop.zoom} disabled={publishingPost} onChange={(event) => setPostCrop((current) => ({ ...current, zoom: Number(event.target.value) }))} /></label>
            <p className="feed-crop-hint">Drag the image to adjust framing.</p>
          </>}
          <div className="feed-crop-footer"><button type="button" className="feed-file-select" disabled={publishingPost} onClick={choosePostImage}><Icon name="image" size={17} />Change image</button><button type="button" disabled={publishingPost} onClick={() => setPostFile(null)}>Remove image</button></div>
        </div> : <button className="feed-file-select" type="button" disabled={publishingPost} onClick={choosePostImage}><Icon name="image" size={18} />Add a photo (optional)</button>}
        <label className="feed-caption-label">Caption<textarea value={postCaption} onChange={(event) => setPostCaption(event.target.value)} maxLength={1000} rows={5} placeholder="Write a caption or share a thought…" /></label>
        <div className="feed-composer-meta"><span>{postCaption.length}/1000</span><span>{postFile ? `${(postFile.size / (1024 * 1024)).toFixed(1)} MB` : "Text-only posts are supported"}</span></div>
        <div className="feed-modal-actions"><button type="button" disabled={publishingPost} onClick={() => setPostComposerOpen(false)}>Cancel</button><button className="primary-button" type="submit" disabled={publishingPost || (!postCaption.trim() && !postFile)}>{publishingPost ? "Publishing…" : "Share post"}</button></div>
      </form>
    </div>}

    {editingPost && <div className="feed-modal-backdrop" onClick={() => !editBusy && setEditingPost(null)}>
      <form className="feed-edit-modal" role="dialog" aria-modal="true" aria-labelledby="feed-edit-title" onSubmit={(event) => void submitEdit(event)} onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">YOUR {editingPost.kind.toUpperCase()}</div><h2 id="feed-edit-title">Edit caption</h2></div><button className="icon-button" type="button" disabled={editBusy} aria-label="Close caption editor" onClick={() => setEditingPost(null)}><Icon name="close" /></button></div>
        <label className="feed-caption-label">Caption<textarea value={editCaption} onChange={(event) => setEditCaption(event.target.value)} maxLength={2000} rows={5} autoFocus placeholder="Add a caption…" /></label>
        <div className="feed-composer-meta"><span>{editCaption.length}/2000</span><span>{editingPost.media ? "Media stays attached" : "Text-only post"}</span></div>
        <div className="feed-modal-actions"><button type="button" disabled={editBusy} onClick={() => setEditingPost(null)}>Cancel</button><button className="primary-button" type="submit" disabled={editBusy || (!editingPost.media && !editCaption.trim())}>{editBusy ? "Saving…" : "Save changes"}</button></div>
      </form>
    </div>}

    {sharingPost && <div className="feed-modal-backdrop" onClick={() => !shareBusy && setSharingPost(null)}>
      <section className="feed-share-modal" role="dialog" aria-modal="true" aria-labelledby="feed-share-title" onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">SHARE INCHAT</div><h2 id="feed-share-title">Send to a chat</h2></div><button type="button" className="icon-button" disabled={shareBusy} aria-label="Close share dialog" onClick={() => setSharingPost(null)}><Icon name="close" /></button></div>
        {chats.length
          ? <div className="feed-share-list">{chats.map((chat) => <div className="feed-share-contact" key={chat.id}>
            <ProfileAvatarButton userId={chat.id} name={chat.name} initials={chat.initials} bg={chat.bg} fg={chat.fg} online={chat.online} className="feed-share-avatar-link" avatarClassName="mini-avatar" onOpenProfile={onOpenProfile} />
            <button type="button" className="feed-share-action" disabled={shareBusy} onClick={() => void sharePost(chat)}>
              <span className="feed-share-copy"><strong>{chat.name}</strong><small>{chat.online ? "Online now" : "Send reel or post"}</small></span>
              <Icon name="send" size={17} />
            </button>
          </div>)}</div>
          : <p className="feed-share-empty">Accept a connection request first to share posts in a chat.</p>}
      </section>
    </div>}

    {activeComments && <div className="feed-modal-backdrop" onClick={() => setActiveComments(null)}>
      <section className="feed-comments-modal" role="dialog" aria-modal="true" aria-labelledby="feed-comments-title" onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">CONVERSATION</div><h2 id="feed-comments-title">Comments</h2></div><button type="button" className="icon-button" aria-label="Close comments" onClick={() => setActiveComments(null)}><Icon name="close" /></button></div>
        <p className="feed-comment-caption">{activeComments.caption || "Post conversation"}</p>
        <div className="feed-comments-list">
          {(activeComments.comments ?? []).filter((comment) => comment.authorId === userId || !extras.restricted.includes(comment.authorId)).map((comment) => <div className="feed-comment-row" key={comment.id}><ProfileAvatarButton userId={comment.authorId} name={comment.authorName} initials={initials(comment.authorName)} bg="#e2f3e8" fg="#159b62" className="mini-avatar-link" avatarClassName="mini-avatar" onOpenProfile={onOpenProfile} /><span><strong>{comment.authorName}</strong>{comment.authorId !== userId && hasHiddenWord(comment.text, extras.hiddenWords) ? <small className="hidden-word-comment">Hidden by your hidden words</small> : <small>{comment.text}</small>}</span></div>)}
          {commentsLoading && <p className="feed-comments-empty">Loading comments…</p>}
          {!commentsLoading && (!activeComments.comments || activeComments.comments.length === 0) && <p className="feed-comments-empty">No comments yet. Start the conversation.</p>}
        </div>
        <form className="feed-comment-form" onSubmit={submitComment}><input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={500} placeholder="Write a comment…" aria-label="Write a comment" /><button className="send-button" type="submit" disabled={commentBusy || !commentDraft.trim()} aria-label="Send comment"><Icon name="send" size={17} /></button></form>
      </section>
    </div>}
  </section>;
}
