import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { VoicePlayer } from "./Voice";
import { usePrefs } from "../../utils/prefs";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { Message } from "../../types";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

/** Full-screen photo viewer. With "tap to show next media", the side thirds move between the message's photos. */
function PhotoViewer({ files, start, onClose }: { files: { url: string; name: string }[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const { tapNextMedia } = usePrefs();
  const step = (by: number) => setIndex((current) => (current + by + files.length) % files.length);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const file = files[index];
  return createPortal(<div className="photo-viewer" role="dialog" aria-modal="true" aria-label={file.name} onClick={(event) => {
    event.stopPropagation();
    const side = event.clientX / window.innerWidth;
    if (tapNextMedia && files.length > 1 && side > 0.67) step(1);
    else if (tapNextMedia && files.length > 1 && side < 0.33) step(-1);
    else onClose();
  }}>
    <img key={file.url} src={file.url} alt={file.name} />
    <div className="photo-viewer-bar" onClick={(event) => event.stopPropagation()}>
      <button type="button" aria-label="Close photo" onClick={onClose}><Icon name="close" /></button>
      <span>{files.length > 1 ? `${index + 1} of ${files.length}` : file.name}</span>
      <a href={file.url} download={file.name} aria-label="Download photo"><Icon name="down" /></a>
    </div>
  </div>, document.body);
}

function formattedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function MessageContent({ message, onPollVote, onEventRsvp, onOpenProfile }: {
  message: Message;
  onPollVote: (pollId: number, optionId: number) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onOpenProfile: (userId: string) => void;
}) {
  const payload = message.payload;
  const { autoLoadMedia, distanceUnit } = usePrefs();
  const [loadMedia, setLoadMedia] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  if (!payload) return null;

  if (payload.kind === "media") return <div className="shared-media-list">
    {viewing !== null && <PhotoViewer files={payload.files.filter((file) => file.mimeType.startsWith("image/"))} start={viewing} onClose={() => setViewing(null)} />}
    {payload.files.map((file) => !autoLoadMedia && !loadMedia && /^(image|video)\//.test(file.mimeType)
      ? <button type="button" className="media-load-button" key={file.id} onClick={() => setLoadMedia(true)}><Icon name="image" size={18} />Load {file.mimeType.startsWith("image/") ? "photo" : "video"} · {Math.ceil(file.sizeBytes / 1024)} KB</button>
      : file.mimeType.startsWith("image/")
      ? <button type="button" key={file.id} className={`shared-media-image-link${file.name.startsWith("sticker-") ? " is-sticker" : ""}`} aria-label={`Open ${file.name}`} onClick={() => setViewing(payload.files.filter((item) => item.mimeType.startsWith("image/")).findIndex((item) => item.id === file.id))}>
        <img className="shared-media-image" src={file.url} alt={file.name} loading="lazy" />
        <span className="shared-media-name">{file.name}</span>
      </button>
      : file.mimeType.startsWith("video/")
        ? <video key={file.id} className="shared-media-video" controls preload="metadata" src={file.url} aria-label={file.name} />
        : file.mimeType.startsWith("audio/")
          ? <VoicePlayer key={file.id} url={file.url} name={file.name} />
        : <a className="shared-media-document" href={file.url} download={file.name} key={file.id}>
          <Icon name="attach" size={18} /><span><strong>{file.name}</strong><small>{Math.ceil(file.sizeBytes / 1024)} KB</small></span><Icon name="chevron" size={18} />
        </a>)}
  </div>;

  if (payload.kind === "feed") return <div className="shared-feed-card">
    {payload.post
      ? <>
        {payload.post.media?.mimeType.startsWith("video/") && <video className="shared-feed-media" src={payload.post.media.url} controls playsInline preload="metadata" aria-label={`${payload.post.authorName}'s shared ${payload.post.kind}`} />}
        {payload.post.media?.mimeType.startsWith("image/") && <img className="shared-feed-media" src={payload.post.media.url} alt={payload.post.caption || `${payload.post.authorName}'s shared post`} loading="lazy" />}
        <span className="shared-feed-copy">
          <strong>{payload.post.kind === "reel" ? "Reel" : "Post"} · {payload.post.authorName}</strong>
          {payload.post.caption && <small>{payload.post.caption}</small>}
        </span>
      </>
      : <span className="shared-feed-copy"><strong>Shared post unavailable</strong><small>The original post or reel is no longer available.</small></span>}
  </div>;

  if (payload.kind === "contact") return <div className="shared-contact-card">
    {payload.contact
      ? <>
        <ProfileAvatarButton userId={payload.contact.id} name={payload.contact.name} initials={initials(payload.contact.name)} bg="#e2f3e8" fg="#159b62" avatarClassName="shared-contact-avatar" onOpenProfile={onOpenProfile} />
        <span><strong>{payload.contact.name}</strong><small>{payload.contact.email}</small></span>
      </>
      : <span><strong>Contact unavailable</strong><small>This shared contact can no longer be displayed.</small></span>}
  </div>;

  if (payload.kind === "location") {
    const coordinates = typeof payload.latitude === "number" && Number.isFinite(payload.latitude)
      && typeof payload.longitude === "number" && Number.isFinite(payload.longitude)
      ? `${payload.latitude.toFixed(5)}, ${payload.longitude.toFixed(5)}`
      : null;
    const accuracy = typeof payload.accuracy === "number" && Number.isFinite(payload.accuracy)
      ? distanceUnit === "imperial" || (distanceUnit === "auto" && /^en-(US|LR|MM)/.test(navigator.language))
        ? ` · ±${Math.round(payload.accuracy * 3.28084)} ft`
        : ` · ±${Math.round(payload.accuracy)} m`
      : "";
    const live = Boolean(payload.liveShareId);
    const ended = Boolean(payload.expiresAt && Date.parse(payload.expiresAt) <= Date.now());
    const mapUrl = coordinates !== null ? `https://www.openstreetmap.org/?mlat=${payload.latitude}&mlon=${payload.longitude}#map=16/${payload.latitude}/${payload.longitude}` : "";
    return <div className={`shared-location-card${live && !ended ? " is-live" : ""}`}>
      <div className="shared-location-map" aria-hidden="true"><span className="shared-location-pin"><Icon name="location" size={22} /></span>{live && !ended && <span className="shared-location-pulse" />}</div>
      <div className="shared-location-body">
        <span className="shared-location-title"><strong>{live ? "Live location" : "Location"}</strong>{live && !ended && <em>LIVE</em>}</span>
        <small>{coordinates !== null
          ? `${coordinates}${accuracy}`
          : live ? "Location is no longer available" : "Coordinates unavailable"}</small>
        {payload.expiresAt && <small>{ended ? "Location sharing ended" : `Sharing until ${formattedDate(payload.expiresAt)}`}</small>}
        {mapUrl && <a className="shared-location-open" href={mapUrl} target="_blank" rel="noreferrer noopener">Open in Maps</a>}
      </div>
    </div>;
  }

  if (payload.kind === "poll") return <div className="shared-poll-card">
    <div className="shared-poll-heading"><Icon name="poll" size={18} /><strong>{payload.poll.question}</strong></div>
    <div className="shared-poll-options">{payload.poll.options.map((option) => <button
      type="button"
      className={`shared-poll-option${option.selected ? " selected" : ""}`}
      key={option.id}
      onClick={() => onPollVote(payload.poll.id, option.id)}
      aria-pressed={option.selected}
      disabled={Boolean(payload.poll.expiresAt && Date.parse(payload.poll.expiresAt) <= Date.now())}
    ><span>{option.text}</span><small>{option.votes}</small></button>)}</div>
    <small className="shared-poll-total">{payload.poll.totalVotes} votes</small>
  </div>;

  if (payload.kind === "event") return <div className="shared-event-card">
    <div className="shared-event-heading"><span className="shared-event-icon"><Icon name="event" size={18} /></span><span><strong>{payload.event.title}</strong><small>{formattedDate(payload.event.startsAt)}</small></span></div>
    {payload.event.place && <p className="shared-event-place">{payload.event.place}</p>}
    {payload.event.description && <p className="shared-event-description">{payload.event.description}</p>}
    <div className="shared-event-actions">
      <button type="button" className={payload.event.myRsvp === "going" ? "selected" : ""} onClick={() => onEventRsvp(payload.event.id, "going")}>Going</button>
      <button type="button" className={payload.event.myRsvp === "interested" ? "selected" : ""} onClick={() => onEventRsvp(payload.event.id, "interested")}>Interested</button>
      <button type="button" className={payload.event.myRsvp === "not_going" ? "selected" : ""} onClick={() => onEventRsvp(payload.event.id, "not_going")}>Can't go</button>
      <span>{payload.event.rsvpCount} responses</span>
    </div>
  </div>;

  return null;
}
