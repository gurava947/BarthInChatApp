import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from "react";
import QRCode from "qrcode";
import { Avatar } from "../Avatar";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { DirectoryUser, FeedPost, StoryUpdate, User } from "../../types";
import { getImageCropGeometry } from "../../utils/cropImage";
import type { ImageCropSettings } from "../../utils/cropImage";
import { formatLastActive } from "../../utils/presence";
import { cleanUsername } from "../../utils/username";
import "./Features.css";
import { ProfileOptions } from "./ProfileOptions";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

type ProfileFields = { name: string; username: string; pronouns: string; bio: string; avatarUrl: string };
type ProfileModal = "edit" | "share" | "discover" | null;

function readProfile(user: User): ProfileFields {
  try {
    const stored = JSON.parse(localStorage.getItem(`inchat-profile-${user.id}`) ?? "null") as Partial<ProfileFields> | null;
    return { name: stored?.name || user.name, username: cleanUsername(stored?.username ?? "") || user.email.split("@")[0], pronouns: stored?.pronouns || "", bio: stored?.bio || "", avatarUrl: stored?.avatarUrl || "" };
  } catch {
    return { name: user.name, username: user.email.split("@")[0], pronouns: "", bio: "", avatarUrl: "" };
  }
}

const shareTargets = [
  { id: "whatsapp", label: "WhatsApp", icon: "chat", buildUrl: (url: string, text: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}` },
  { id: "telegram", label: "Telegram", icon: "send", buildUrl: (url: string, text: string) => `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  { id: "facebook", label: "Facebook", icon: "share", buildUrl: (url: string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
  { id: "linkedin", label: "LinkedIn", icon: "link", buildUrl: (url: string) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}` },
  { id: "x", label: "X", icon: "share", buildUrl: (url: string, text: string) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}` },
] as const;

export function ProfilePage({ viewerId = "", user, isOwnProfile, connectionStatus, connections, connectionsList, followingIds, feed, updates, updateCount, directory, onOpenProfile, onGoBack, onOpenPost, onOpenSettings, onConnect, onToggleFollow, onCreatePost, onDeletePost, onDeleteUpdate, onSaveProfile }: {
  user: User;
  viewerId?: string;
  isOwnProfile: boolean;
  connectionStatus: DirectoryUser["status"] | "self";
  connections: number;
  connectionsList: DirectoryUser[];
  followingIds: string[];
  feed: FeedPost[];
  updates: StoryUpdate[];
  updateCount: number;
  directory: DirectoryUser[];
  onOpenProfile: (userId: string) => void;
  onGoBack: () => void;
  onOpenPost: (post: FeedPost) => void;
  onOpenSettings: () => void;
  onConnect: (personId: string) => void;
  onToggleFollow: (personId: string, isFollowing: boolean) => Promise<void>;
  onCreatePost: () => void;
  onDeletePost: (postId: string) => void;
  onDeleteUpdate: (updateId: string) => void;
  onSaveProfile: (fields: ProfileFields) => void;
}) {
  const [modal, setModal] = useState<ProfileModal>(null);
  const [tab, setTab] = useState<"posts" | "reels" | "updates" | "connections">("posts");
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const [pendingFollowIds, setPendingFollowIds] = useState<Set<string>>(() => new Set());
  const [openPostMenuId, setOpenPostMenuId] = useState<string | null>(null);
  const [fields, setFields] = useState<ProfileFields>(() => readProfile(user));
  const [photoDraft, setPhotoDraft] = useState("");
  const [photoDimensions, setPhotoDimensions] = useState<{ width: number; height: number } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const cropDrag = useRef<{ startX: number; startY: number; cropX: number; cropY: number; panX: number; panY: number } | null>(null);
  const [profileSaveError, setProfileSaveError] = useState("");
  const [shareMessage, setShareMessage] = useState("");
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const myPosts = feed.filter((post) => post.authorId === user.id);
  const posts = myPosts.filter((post) => post.kind === "post");
  const reels = myPosts.filter((post) => post.kind === "reel");
  const visiblePosts = tab === "posts" ? posts : reels;
  const joined = new Date(user.createdAt);
  const joinedText = Number.isNaN(joined.getTime()) ? "Member" : `Joined ${joined.toLocaleDateString([], { month: "long", year: "numeric" })}`;
  const profileUrl = `${window.location.origin}/profile/${encodeURIComponent(fields.username)}`;
  const photoCropPreviewStyle = photoDimensions
    ? getImageCropGeometry(photoDimensions.width, photoDimensions.height, { aspect: "square", zoom: cropZoom, ...cropOffset }).previewStyle
    : { display: "none" };

  useEffect(() => {
    setFields(readProfile(user));
  }, [user.id]);

  useEffect(() => {
    if (modal !== "share") return;
    let active = true;
    void QRCode.toDataURL(profileUrl, { width: 220, margin: 2, errorCorrectionLevel: "M", color: { dark: "#14231a", light: "#ffffff" } })
      .then((url) => { if (active) setQrCodeUrl(url); })
      .catch(() => { if (active) setQrCodeUrl(""); });
    return () => { active = false; };
  }, [modal, profileUrl]);

  const cropPhoto = (source: string, zoom: number, x: number, y: number) => new Promise<string>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const settings: ImageCropSettings = { aspect: "square", zoom, x, y };
      const geometry = getImageCropGeometry(image.naturalWidth, image.naturalHeight, settings);
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext("2d");
      if (!context) { reject(new Error("Profile photo cropping is unavailable in this browser.")); return; }
      context.drawImage(image, geometry.sourceX, geometry.sourceY, geometry.cropWidth, geometry.cropHeight, 0, 0, 512, 512);
      try { resolve(canvas.toDataURL("image/jpeg", .9)); }
      catch { reject(new Error("The selected profile photo could not be cropped.")); }
    };
    image.onerror = () => reject(new Error("The selected profile photo could not be decoded."));
    image.src = source;
  });
  const saveProfile = async () => {
    setProfileSaveError("");
    try {
      const avatarUrl = photoDraft ? await cropPhoto(photoDraft, cropZoom, cropOffset.x, cropOffset.y) : fields.avatarUrl;
      const next = { ...fields, name: fields.name.trim() || user.name, username: cleanUsername(fields.username) || user.email.split("@")[0], avatarUrl };
      localStorage.setItem(`inchat-profile-${user.id}`, JSON.stringify(next));
      setFields(next);
      onSaveProfile(next);
      setModal(null);
    } catch (cause) {
      setProfileSaveError(cause instanceof Error ? cause.message : "Could not save your profile.");
    }
  };
  const beginCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!photoDimensions) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const geometry = getImageCropGeometry(photoDimensions.width, photoDimensions.height, { aspect: "square", zoom: cropZoom, ...cropOffset });
    cropDrag.current = {
      startX: event.clientX,
      startY: event.clientY,
      cropX: cropOffset.x,
      cropY: cropOffset.y,
      panX: (photoDimensions.width - geometry.cropWidth) * event.currentTarget.clientWidth / geometry.cropWidth / 2,
      panY: (photoDimensions.height - geometry.cropHeight) * event.currentTarget.clientHeight / geometry.cropHeight / 2,
    };
  };
  const updateCropDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = cropDrag.current;
    if (!drag) return;
    setCropOffset({
      x: Math.max(-1, Math.min(1, drag.cropX - (event.clientX - drag.startX) / Math.max(1, drag.panX))),
      y: Math.max(-1, Math.min(1, drag.cropY - (event.clientY - drag.startY) / Math.max(1, drag.panY))),
    });
  };
  const finishCropDrag = () => { cropDrag.current = null; };
  const selectPhoto = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => { setPhotoDraft(typeof reader.result === "string" ? reader.result : ""); setPhotoDimensions(null); setCropZoom(1); setCropOffset({ x: 0, y: 0 }); setProfileSaveError(""); };
    reader.readAsDataURL(file);
  };
  const copyProfile = async () => {
    try { await navigator.clipboard.writeText(profileUrl); setShareMessage("Profile link copied"); }
    catch { setShareMessage(profileUrl); }
  };
  const shareProfile = async () => {
    if (!navigator.share) { await copyProfile(); return; }
    try { await navigator.share({ title: `${fields.name} on INChat`, text: `View ${fields.name}'s INChat profile`, url: profileUrl }); }
    catch { /* User cancelled the native share sheet. */ }
  };
  const profileTabOrder = ["posts", "reels", "updates", "connections"] as const;
  const onProfileTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) { swipeStart.current = null; return; }
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea, select, video, audio, [contenteditable='true'], [role='dialog']")) {
      swipeStart.current = null;
      return;
    }
    swipeStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  };
  const onProfileTouchEnd = (event: ReactTouchEvent<HTMLElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 56 || Math.abs(deltaX) < Math.abs(deltaY) * 1.3) return;
    setTab((current) => {
      const currentIndex = profileTabOrder.indexOf(current);
      const nextIndex = Math.max(0, Math.min(profileTabOrder.length - 1, currentIndex + (deltaX < 0 ? 1 : -1)));
      return profileTabOrder[nextIndex];
    });
  };
  const toggleFollow = async (personId: string, isFollowing: boolean) => {
    if (pendingFollowIds.has(personId)) return;
    setPendingFollowIds((current) => new Set(current).add(personId));
    try { await onToggleFollow(personId, isFollowing); }
    finally {
      setPendingFollowIds((current) => {
        const next = new Set(current);
        next.delete(personId);
        return next;
      });
    }
  };

  return <section className={`page-section profile-page${isOwnProfile ? "" : " profile-readonly"}`} onTouchStart={onProfileTouchStart} onTouchEnd={onProfileTouchEnd} onTouchCancel={() => { swipeStart.current = null; }}>
    <div className="profile-page-heading"><div><h1>{isOwnProfile ? "Profile" : `${fields.name}'s profile`}</h1></div><div className="profile-heading-actions"><button className="profile-back-button" type="button" onClick={onGoBack}><Icon name="back" size={17} />Back</button><button className="profile-share-button" type="button" aria-label={`Share ${isOwnProfile ? "your" : `${fields.name}'s`} profile`} title="Share profile" onClick={() => setModal("share")}><Icon name="share" size={18} /></button>{!isOwnProfile && viewerId && <ProfileOptions viewerId={viewerId} personId={user.id} name={fields.name} profileUrl={profileUrl} connected={connectionStatus === "connected"} onShowQr={() => setModal("share")} />}<button className="profile-settings-button" type="button" aria-label="Settings" title="Settings" onClick={onOpenSettings}><Icon name="settings" size={19} /></button></div></div>
    <section className="profile-hero surface-card" aria-label="Your account details">
      {isOwnProfile ? <button className="profile-page-avatar-button" type="button" onClick={() => setModal("edit")} aria-label="Edit profile photo"><Avatar initials={initials(fields.name)} imageUrl={fields.avatarUrl} bg="#e2f3e8" fg="#159b62" className="profile-page-avatar" /><span className="profile-photo-plus"><Icon name="plus" size={13} /></span></button> : <Avatar initials={initials(fields.name)} imageUrl={fields.avatarUrl} bg="#e2f3e8" fg="#159b62" className="profile-page-avatar profile-readonly-avatar" />}
      <div className="profile-identity"><h2>{fields.name}</h2><p>@{fields.username} · {user.email}</p>{fields.pronouns && <small>{fields.pronouns}</small>}{fields.bio && <p className="profile-bio">{fields.bio}</p>}{isOwnProfile && <small>{joinedText}</small>}</div>
      <div className="profile-stats" aria-label="Your activity totals"><button type="button" className={tab === "posts" ? "active" : ""} onClick={() => setTab("posts")}><strong>{posts.length}</strong><span>Posts</span></button><button type="button" className={tab === "reels" ? "active" : ""} onClick={() => setTab("reels")}><strong>{reels.length}</strong><span>Reels</span></button><button type="button" className={tab === "updates" ? "active" : ""} onClick={() => setTab("updates")}><strong>{updateCount}</strong><span>Updates</span></button><button type="button" className={tab === "connections" ? "active" : ""} onClick={() => setTab("connections")}><strong>{connections}</strong><span>Connections</span></button></div>
      <div className="profile-hero-actions">{isOwnProfile ? <><button className="primary-button" type="button" onClick={() => setModal("edit")}><Icon name="edit" size={15} />Edit profile</button><section className="profile-complete-card surface-card"><div><strong>Complete your profile</strong><p>Add a bio and discover people to make your profile feel like yours.</p></div><div className="profile-complete-actions"><button className="profile-add-bio" type="button" onClick={() => setModal("edit")}><Icon name="edit" size={14} />Add bio</button></div></section></> : <button className="primary-button profile-connect-button" type="button" disabled={connectionStatus !== "available"} onClick={() => onConnect(user.id)}>{connectionStatus === "connected" ? "Connected" : connectionStatus === "outgoing" ? "Requested" : connectionStatus === "incoming" ? "Request received" : "Connect"}</button>}</div>
    </section>
    {isOwnProfile && <div className="profile-bottom-actions" aria-label="Profile actions"><button className="profile-bottom-share" type="button" onClick={() => setModal("share")}><Icon name="share" size={15} />Share Profile</button><button className="profile-bottom-find" type="button" style={{ background: "var(--social-gradient)" }} onClick={() => setModal("discover")}><Icon name="search" size={15} />Find people</button></div>}
    <div className="profile-tabs" role="tablist" aria-label="Profile content"><button type="button" role="tab" aria-selected={tab === "posts"} className={tab === "posts" ? "active" : ""} onClick={() => setTab("posts")}><Icon name="image" size={16} />Posts <span>{posts.length}</span></button><button type="button" role="tab" aria-selected={tab === "reels"} className={tab === "reels" ? "active" : ""} onClick={() => setTab("reels")}><Icon name="movie" size={16} />Reels <span>{reels.length}</span></button><button type="button" role="tab" aria-selected={tab === "updates"} className={tab === "updates" ? "active" : ""} onClick={() => setTab("updates")}><Icon name="updates" size={16} />Updates <span>{updates.length}</span></button><button type="button" role="tab" aria-selected={tab === "connections"} className={tab === "connections" ? "active" : ""} onClick={() => setTab("connections")}><Icon name="user" size={16} />Connections <span>{connections}</span></button></div>
    {(tab === "posts" || tab === "reels") && (visiblePosts.length ? <div className="profile-post-grid" aria-label={`Your ${tab}`}>
      {visiblePosts.map((post) => <article className="profile-post-item" key={post.id} data-post-id={post.id}><button className="profile-post-tile" type="button" onClick={() => onOpenPost(post)} aria-label={`Open your ${post.kind}: ${post.caption || "untitled"}`}>{post.media?.mimeType.startsWith("image/") && <img src={post.media.url} alt={post.caption || "Your post"} loading="lazy" />}{post.media?.mimeType.startsWith("video/") && <video src={post.media.url} muted playsInline preload="metadata" aria-hidden="true" />}{!post.media && <span className="profile-text-tile">{post.caption}</span>}{post.media && <span className="profile-tile-kind"><Icon name={post.kind === "reel" ? "movie" : "image"} size={16} /></span>}</button>{isOwnProfile && <><button className="profile-post-menu-trigger" type="button" aria-label={`More options for your ${post.kind}`} aria-expanded={openPostMenuId === post.id} onClick={() => setOpenPostMenuId((current) => current === post.id ? null : post.id)}><Icon name="moreVertical" size={18} /></button>{openPostMenuId === post.id && <div className="profile-post-menu"><button type="button" onClick={() => { setOpenPostMenuId(null); onDeletePost(post.id); }}><Icon name="delete" size={15} />Delete {post.kind}</button></div>}</>}</article>)}
    </div> : <div className="profile-empty-state"><span className="empty-search-icon"><Icon name={tab === "reels" ? "movie" : "plus"} size={21} /></span><strong>Create your first {tab === "reels" ? "reel" : "post"}</strong><p>Share a moment with your connections.</p>{isOwnProfile && <button className="primary-button" type="button" onClick={onCreatePost}>Create</button>}</div>)}
    {tab === "updates" && (updates.length ? <div className="profile-updates-grid">{updates.map((update) => <article className="profile-update-card" key={update.id} data-update-id={update.id}>{update.media?.mimeType.startsWith("image/") && <img src={update.media.url} alt={update.caption || "Your update"} loading="lazy" />}{update.media?.mimeType.startsWith("video/") && <video src={update.media.url} muted playsInline preload="metadata" />}{update.caption && <p>{update.caption}</p>}<small>Expires {new Date(update.expiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small>{isOwnProfile && <button type="button" aria-label="Delete this update" onClick={() => onDeleteUpdate(update.id)}><Icon name="delete" size={16} />Delete</button>}</article>)}</div> : <div className="profile-empty-state"><span className="empty-search-icon"><Icon name="updates" size={21} /></span><strong>No updates yet</strong><p>Your shared updates will appear here.</p></div>)}
    {tab === "connections" && (connectionsList.length ? <div className="profile-connection-row" aria-label="Your connections">{connectionsList.map((person) => { const isFollowing = followingIds.includes(person.id); const pending = pendingFollowIds.has(person.id); return <article className="profile-connection-card" key={person.id}><ProfileAvatarButton className="profile-connection-avatar-link" userId={person.id} name={person.name} initials={person.initials} bg={person.bg} fg={person.fg} online={person.online} onOpenProfile={onOpenProfile} /><span className="profile-connection-copy"><strong>{person.name}</strong><small>{person.online ? "Online" : formatLastActive(person.lastSeenAt)}</small></span><button className={`profile-follow-toggle${isFollowing ? " is-following" : ""}`} type="button" aria-pressed={isFollowing} aria-label={isFollowing ? `Unfollow ${person.name}` : `Follow ${person.name}`} title={isFollowing ? `Unfollow ${person.name}` : `Follow ${person.name}`} disabled={pending} onClick={() => void toggleFollow(person.id, isFollowing)}>{pending ? "Updating…" : isFollowing ? "Following" : "Follow"}</button></article>; })}</div> : <div className="profile-empty-state"><span className="empty-search-icon"><Icon name="user" size={21} /></span><strong>No connections yet</strong><p>Find people and connect to see them here.</p>{isOwnProfile && <button className="primary-button" type="button" onClick={() => setModal("discover")}>Find people</button>}</div>)}

    {modal === "edit" && <div className="profile-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title" onClick={() => setModal(null)}>
      <form className="profile-modal" onSubmit={(event) => { event.preventDefault(); void saveProfile(); }} onClick={(event) => event.stopPropagation()}>
        <div className="profile-modal-heading"><div><p className="eyebrow">YOUR PROFILE</p><h2 id="edit-profile-title">Edit profile</h2></div><button type="button" className="icon-button" onClick={() => setModal(null)} aria-label="Close"><Icon name="close" /></button></div>
        <label className="profile-photo-picker"><span className="edit-photo-preview"><Avatar initials={initials(fields.name)} imageUrl={photoDraft || fields.avatarUrl} bg="#e2f3e8" fg="#159b62" className="profile-page-avatar" /><strong>{photoDraft ? "Crop selected photo" : "Add profile photo"}</strong><small>JPG, PNG or WebP · up to 8 MB</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { selectPhoto(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>
        {photoDraft && <div className="profile-crop-editor">
          <div className="profile-crop-window" onPointerDown={beginCropDrag} onPointerMove={updateCropDrag} onPointerUp={finishCropDrag} onPointerCancel={finishCropDrag}>
            <img src={photoDraft} alt="Crop preview" draggable={false} onLoad={(event) => setPhotoDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={photoCropPreviewStyle} />
          </div>
          <label>Crop zoom<input type="range" min="1" max="2.5" step="0.05" value={cropZoom} onChange={(event) => setCropZoom(Number(event.target.value))} /></label>
          <label>Horizontal framing<input type="range" min="-1" max="1" step="0.01" value={cropOffset.x} onChange={(event) => setCropOffset((current) => ({ ...current, x: Number(event.target.value) }))} /></label>
          <label>Vertical framing<input type="range" min="-1" max="1" step="0.01" value={cropOffset.y} onChange={(event) => setCropOffset((current) => ({ ...current, y: Number(event.target.value) }))} /></label>
          <small>Drag the square preview or use the framing controls.</small>
        </div>}
        {profileSaveError && <p className="profile-form-error" role="alert">{profileSaveError}</p>}
        <label>Name<input value={fields.name} onChange={(event) => setFields({ ...fields, name: event.target.value })} maxLength={60} required /></label>
        <label>Username<input value={fields.username} onChange={(event) => setFields({ ...fields, username: event.target.value })} maxLength={30} /></label>
        <label>Pronouns<input value={fields.pronouns} onChange={(event) => setFields({ ...fields, pronouns: event.target.value })} maxLength={30} placeholder="Add your pronouns" /></label>
        <label>Bio<textarea value={fields.bio} onChange={(event) => setFields({ ...fields, bio: event.target.value })} maxLength={150} rows={4} placeholder="Tell people a little about you" /></label>
        <div className="profile-modal-actions"><button type="button" onClick={() => setModal(null)}>Cancel</button><button className="primary-button" type="submit"><Icon name="check" size={15} />Save</button></div>
      </form>
    </div>}
    {modal === "share" && <div className="profile-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="share-profile-title" onClick={() => setModal(null)}><div className="profile-modal share-profile-modal" onClick={(event) => event.stopPropagation()}><div className="profile-modal-heading"><div><p className="eyebrow">SHARE YOUR PROFILE</p><h2 id="share-profile-title">{fields.name}</h2><small>@{fields.username}</small></div><button type="button" className="icon-button" onClick={() => setModal(null)} aria-label="Close"><Icon name="close" /></button></div><div className="share-qr-wrap">{qrCodeUrl ? <img className="profile-qr-image" src={qrCodeUrl} alt={`Scannable QR code for ${fields.name}'s profile`} /> : <span className="profile-qr-loading">Preparing QR code…</span>}<span>Scan to view @{fields.username}</span></div><div className="share-social-grid" aria-label="Share profile on social media">{shareTargets.map((target) => <a className={`share-social-button share-social-${target.id}`} href={target.buildUrl(profileUrl, `View ${fields.name}'s INChat profile`)} target="_blank" rel="noreferrer" key={target.id}><Icon name={target.icon} size={16} /><span>{target.label}</span></a>)}</div><div className="share-profile-actions"><button type="button" className="primary-button" onClick={() => void shareProfile()}><Icon name="share" size={15} />Share profile</button><button type="button" onClick={() => setModal("discover")}><Icon name="search" size={15} />Find people</button></div></div></div>}
    {modal === "discover" && <div className="profile-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="discover-title" onClick={() => setModal(null)}><div className="profile-modal discover-modal" onClick={(event) => event.stopPropagation()}><div className="profile-modal-heading"><div><p className="eyebrow">DISCOVER PEOPLE</p><h2 id="discover-title">People you may know</h2></div><button type="button" className="icon-button" onClick={() => setModal(null)} aria-label="Close"><Icon name="close" /></button></div><div className="discover-list">{directory.filter((person) => person.id !== user.id).map((person) => <div className="discover-row" key={person.id}><ProfileAvatarButton userId={person.id} name={person.name} initials={person.initials} bg={person.bg} fg={person.fg} online={person.online} onOpenProfile={onOpenProfile} /><span><strong>{person.name}</strong><small>{person.email}</small></span><button type="button" disabled={person.status !== "available"} onClick={() => onConnect(person.id)}>{person.status === "connected" ? "Following" : person.status === "outgoing" ? "Requested" : "Follow"}</button></div>)}{directory.length <= 1 && <p className="profile-modal-empty">More people will appear here when another local account signs in.</p>}</div></div></div>}
  </section>;
}
