import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VoicePlayer } from "./Voice";
import { usePrefs } from "../../utils/prefs";
import { discardMessage } from "../../utils/outbox";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { initialsOf, useSocial } from "../Social/context";
import { Sheet } from "./Dialogs";
import { EventCover } from "./share/EventCover";
import { FileBadge, fileSize } from "./share/MediaReview";
import { mapLink, TileMap, type Spot } from "./share/TileMap";
import type { EventPayload, MediaFile, Message, Person, PollPayload, SharedContact } from "../../types";

const isVisual = (file: MediaFile) => /^(image|video)\//.test(file.mimeType) && !/^(sticker|videonote)-/.test(file.name);

/** Full-screen photos and videos. With "tap to show next media", the side thirds move between them. */
function PhotoViewer({ files, start, onClose }: { files: MediaFile[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const { tapNextMedia } = usePrefs();
  const swipe = useRef<{ x: number; y: number } | null>(null);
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
  const video = file.mimeType.startsWith("video/");
  return createPortal(<div className="photo-viewer" role="dialog" aria-modal="true" aria-label={file.name} onTouchStart={(event) => {
    event.stopPropagation();
    swipe.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }} onTouchEnd={(event) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from) return;
    const dx = event.changedTouches[0].clientX - from.x;
    const dy = event.changedTouches[0].clientY - from.y;
    if (dy > 110 && dy > Math.abs(dx)) onClose();
    else if (files.length > 1 && Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
  }} onClick={(event) => {
    event.stopPropagation();
    if (video && event.target instanceof HTMLVideoElement) return;
    const side = event.clientX / window.innerWidth;
    if (tapNextMedia && files.length > 1 && side > 0.67) step(1);
    else if (tapNextMedia && files.length > 1 && side < 0.33) step(-1);
    else onClose();
  }}>
    {video ? <video key={file.url} src={file.url} controls autoPlay playsInline /> : <img key={file.url} src={file.url} alt={file.name} />}
    <div className="photo-viewer-bar" onClick={(event) => event.stopPropagation()}>
      <button type="button" aria-label="Close photo" onClick={onClose}><Icon name="close" /></button>
      <span>{files.length > 1 ? `${index + 1} of ${files.length}` : file.name}</span>
      <a href={file.url} download={file.name} aria-label="Download photo"><Icon name="down" /></a>
    </div>
  </div>, document.body);
}

/** How far a file has gone, with a way to stop it. */
function Going({ message }: { message: Message }) {
  if (message.sending !== "queued") return null;
  const done = Math.round((message.progress ?? 0) * 100);
  return <button type="button" className="going-ring" aria-label={`Sending, ${done}%. Cancel`} onClick={(event) => { event.stopPropagation(); if (message.clientId) discardMessage(message.clientId); }}>
    <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" /><circle className="is-done" cx="20" cy="20" r="17" pathLength="100" strokeDasharray={`${Math.max(4, done)} 100`} /></svg><Icon name="close" size={18} />
  </button>;
}

/** A round video message: plays silently, and from the start with sound when tapped. */
function RoundVideo({ file }: { file: MediaFile }) {
  const video = useRef<HTMLVideoElement>(null);
  const [loud, setLoud] = useState(false);
  const [at, setAt] = useState(0);
  return <button type="button" className={`round-video${loud ? " is-loud" : ""}`} aria-label={loud ? "Stop round video" : "Play round video with sound"} onClick={() => {
    const player = video.current;
    if (!player) return;
    player.muted = loud;
    player.loop = loud;
    if (!loud) player.currentTime = 0;
    void player.play().catch(() => undefined);
    setLoud(!loud);
  }}>
    <video ref={video} src={file.url} muted loop autoPlay playsInline preload="metadata" onTimeUpdate={(event) => { const { currentTime, duration } = event.currentTarget; if (duration) setAt(currentTime / duration); }} onEnded={(event) => { const player = event.currentTarget; player.muted = true; player.loop = true; setLoud(false); void player.play().catch(() => undefined); }} />
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="100" strokeDasharray={`${at * 100} 100`} /></svg>
    {!loud && <span><Icon name="volumeOff" size={16} /></span>}
  </button>;
}

function Media({ message, files }: { message: Message; files: MediaFile[] }) {
  const { autoLoadMedia } = usePrefs();
  const [load, setLoad] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const visuals = files.filter(isVisual);
  const others = files.filter((file) => !isVisual(file));
  const held = !autoLoadMedia && !load && !message.sending;
  return <div className="shared-media-list">
    {viewing !== null && <PhotoViewer files={visuals} start={viewing} onClose={() => setViewing(null)} />}
    {visuals.length > 0 && (held
      ? <button type="button" className="media-load-button" onClick={() => setLoad(true)}><Icon name="image" size={18} />Load {visuals.length > 1 ? `${visuals.length} items` : visuals[0].mimeType.startsWith("image/") ? "photo" : "video"} · {fileSize(visuals.reduce((sum, file) => sum + file.sizeBytes, 0))}</button>
      : <div className={`album is-${Math.min(visuals.length, 4)}`}>
        {visuals.slice(0, 4).map((file, place) => <button type="button" key={file.id} className="shared-media-image-link" aria-label={`Open ${file.name}`} onClick={() => setViewing(place)}>
          {file.mimeType.startsWith("image/")
            ? <img className="shared-media-image" src={file.url} alt={file.name} loading="lazy" />
            : <><video className="shared-media-video" src={`${file.url}#t=0.1`} muted playsInline preload="metadata" aria-label={file.name} /><span className="album-play"><Icon name="play" size={28} /></span></>}
          {place === 3 && visuals.length > 4 && <b className="album-more">+{visuals.length - 4}</b>}
        </button>)}
        <Going message={message} />
      </div>)}
    {others.map((file) => file.name.startsWith("sticker-") && file.mimeType.startsWith("image/")
      ? <span key={file.id} className={`chat-sticker moves-${file.name.split("-")[1]}`}><img src={file.url} alt="Sticker" /></span>
      : file.name.startsWith("videonote-")
        ? <div key={file.id} className="round-video-wrap"><RoundVideo file={file} /><Going message={message} /></div>
        : file.mimeType.startsWith("audio/")
          ? <div key={file.id} className="going-wrap"><VoicePlayer url={file.url} name={file.name} /><Going message={message} /></div>
          : <a className="shared-media-document" href={file.url} download={file.name} key={file.id} target="_blank" rel="noreferrer">
            <FileBadge name={file.name} /><span><strong>{file.name}</strong><small>{fileSize(file.sizeBytes)}</small></span>{message.sending ? <Going message={message} /> : <Icon name="down" size={20} />}
          </a>)}
  </div>;
}

function Contacts({ people, me, onOpenProfile }: { people: SharedContact[]; me: string; onOpenProfile: (id: string) => void }) {
  const { chats, openChat } = useSocial();
  const [open, setOpen] = useState(false);
  const row = (person: SharedContact) => <div className="shared-contact-row" key={person.id}>
    <button type="button" className="shared-contact-who" onClick={() => onOpenProfile(person.id)}><MiniFace id={person.id} initials={initialsOf(person.name)} bg="var(--accent-soft)" fg="var(--accent)" /><strong>{person.name}</strong></button>
  </div>;
  const reach = (person: SharedContact) => chats.some((chat) => chat.id === person.id) ? openChat(person.id) : onOpenProfile(person.id);
  return <div className="shared-contact-card">
    {people.slice(0, open ? people.length : 3).map(row)}
    <div className="card-actions">
      {people.length > 3 && <button type="button" onClick={() => setOpen(!open)}>{open ? "Show less" : `Show all ${people.length}`}</button>}
      {people.length === 1 && <button type="button" onClick={() => reach(people[0])}>{people[0].id === me || !chats.some((chat) => chat.id === people[0].id) ? "View profile" : "Message"}</button>}
    </div>
  </div>;
}

function Poll({ poll, onVote }: { poll: PollPayload; onVote: (optionId: number, selected: boolean) => void }) {
  const [showing, setShowing] = useState(false);
  const closed = Boolean(poll.expiresAt && Date.parse(poll.expiresAt) <= Date.now());
  const voted = poll.options.some((option) => option.selected);
  const most = Math.max(1, ...poll.options.map((option) => option.votes));
  return <div className="shared-poll-card">
    <div className="shared-poll-heading"><strong>{poll.question}</strong><small>{closed ? "Closed" : poll.multiple ? "Choose one or more" : "Choose one"}</small></div>
    <div className="shared-poll-options">{poll.options.map((option) => <button
      type="button"
      className={`shared-poll-option${option.selected ? " selected" : ""}`}
      key={option.id}
      onClick={() => onVote(option.id, !option.selected)}
      aria-pressed={option.selected}
      disabled={closed}
    >
      <i className={`poll-mark${poll.multiple ? " is-square" : ""}`}>{option.selected && <Icon name="check" size={14} />}</i>
      <span>{option.text}</span>
      <em>{option.voters?.slice(0, 3).map((voter) => <MiniFace key={voter.id} id={voter.id} initials={initialsOf(voter.name)} bg="var(--accent-soft)" fg="var(--accent)" />)}</em>
      <small>{option.votes}</small>
      <b className="poll-bar"><i style={{ width: voted || closed || option.votes ? `${(option.votes / most) * 100}%` : 0 }} /></b>
    </button>)}</div>
    <div className="card-actions"><button type="button" disabled={!poll.totalVotes} onClick={() => setShowing(true)}>{poll.totalVotes ? `View votes · ${poll.totalVotes}` : "No votes yet"}</button></div>
    {showing && <Sheet title="Votes" onClose={() => setShowing(false)}>{poll.options.map((option) => <PeopleList key={option.id} title={option.text} people={option.voters ?? []} count={option.votes} />)}</Sheet>}
  </div>;
}

function PeopleList({ title, people, count }: { title: string; people: Person[]; count: number }) {
  return <section className="people-list"><h3>{title}<small>{count}</small></h3>{people.map((person) => <p key={person.id}><MiniFace id={person.id} initials={initialsOf(person.name)} bg="var(--accent-soft)" fg="var(--accent)" />{person.name}</p>)}</section>;
}

/** Puts the event in the device's own calendar. */
function saveToCalendar(event: EventPayload) {
  const stamp = (value: string | number) => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const clean = (value: string) => value.replace(/[\;,]/g, "\\$&").replace(/\n/g, "\\n");
  const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//INChat//EN", "BEGIN:VEVENT", `UID:inchat-${event.id}`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(event.startsAt)}`,
    `DTEND:${stamp(event.endsAt ?? Date.parse(event.startsAt) + 3_600_000)}`, `SUMMARY:${clean(event.title)}`, ...(event.place ? [`LOCATION:${clean(event.place)}`] : []), ...(event.description ? [`DESCRIPTION:${clean(event.description)}`] : []),
    ...(event.remindMinutes ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${clean(event.title)}`, `TRIGGER:-PT${event.remindMinutes}M`, "END:VALARM"] : []), "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  link.download = `${event.title.replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 40) || "event"}.ics`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

function EventCard({ event, onReply, onCall }: { event: EventPayload; onReply: (answer: "going" | "interested" | "not_going") => void; onCall?: (kind: "voice" | "video") => void }) {
  const [showing, setShowing] = useState(false);
  const starts = new Date(event.startsAt);
  const ends = event.endsAt ? new Date(event.endsAt) : null;
  const time = (date: Date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = (date: Date) => date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  const over = (ends ?? new Date(starts.getTime() + 3_600_000)).getTime() < Date.now();
  return <div className={`shared-event-card${over ? " is-over" : ""}`}>
    <EventCover name={event.cover} picture={event.coverMedia?.url} />
    <div className="event-top"><span className="event-day"><b>{starts.getDate()}</b>{starts.toLocaleDateString([], { month: "short" })}</span><span><strong>{event.title}</strong><small>{over ? "Finished" : `${day(starts)}, ${time(starts)}${ends ? ` to ${ends.toDateString() === starts.toDateString() ? "" : `${day(ends)}, `}${time(ends)}` : ""}`}</small></span></div>
    {event.place && <p className="shared-event-place"><Icon name="location" size={16} />{event.place}</p>}
    {event.description && <p className="shared-event-description">{event.description}</p>}
    {event.call && !over && <button type="button" className="event-call" disabled={!onCall} onClick={() => onCall?.(event.call!)}><Icon name={event.call === "video" ? "video" : "call"} size={18} />Start {event.call} call</button>}
    <div className="shared-event-actions">{([["going", "Going"], ["interested", "Maybe"], ["not_going", "Can't go"]] as const).map(([id, name]) => <button type="button" key={id} className={event.myRsvp === id ? "selected" : ""} aria-pressed={event.myRsvp === id} disabled={over} onClick={() => onReply(id)}>{name}</button>)}</div>
    <div className="card-actions"><button type="button" onClick={() => setShowing(true)}>{event.rsvpCount ? `${event.going?.length ?? 0} going` : "No replies yet"}</button>{!over && <button type="button" onClick={() => saveToCalendar(event)}>Add to calendar</button>}</div>
    {showing && <Sheet title={event.title} onClose={() => setShowing(false)}><PeopleList title="Going" people={event.going ?? []} count={event.going?.length ?? 0} /><PeopleList title="Maybe" people={event.maybe ?? []} count={event.maybe?.length ?? 0} />{event.guests && <p className="tg-hint">Guests are welcome.</p>}</Sheet>}
  </div>;
}

function Place({ spot, label, accuracy, live, expiresAt }: { spot: Spot | null; label?: string; accuracy: number | null; live: boolean; expiresAt?: string | null }) {
  const { distanceUnit } = usePrefs();
  const [open, setOpen] = useState(false);
  const [center, setCenter] = useState<Spot | null>(null);
  const ended = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  const feet = distanceUnit === "imperial" || (distanceUnit === "auto" && /^en-(US|LR|MM)/.test(navigator.language));
  const near = accuracy !== null ? `Right to about ${Math.max(1, Math.round(accuracy * (feet ? 3.28084 : 1)))} ${feet ? "ft" : "m"}` : "";
  const title = label || (live ? "Live location" : "Location");
  return <div className={`shared-location-card${live && !ended ? " is-live" : ""}`}>
    {spot ? <button type="button" className="location-picture" aria-label={`Open map: ${title}`} onClick={() => { setCenter(spot); setOpen(true); }}><TileMap spot={spot} zoom={15} /></button> : <span className="location-gone"><Icon name="location" size={26} /></span>}
    <div className="shared-location-body">
      <span className="shared-location-title"><strong>{title}</strong>{live && !ended && <em>LIVE</em>}</span>
      <small>{!spot ? (live ? "Sharing has ended" : "This place is not available") : live && expiresAt ? (ended ? "Sharing has ended" : `Until ${new Date(expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`) : near}</small>
    </div>
    {spot && <div className="card-actions"><a className="shared-location-open" href={mapLink(spot)} target="_blank" rel="noreferrer noopener">Open in Maps</a></div>}
    {open && spot && center && <Sheet title={title} className="share-sheet is-map" onClose={() => setOpen(false)}>
      <div className="location-map is-tall"><TileMap spot={center} me={spot} onMove={setCenter} pin={<span />} /></div>
      <div className="tg-sheet-actions"><button type="button" onClick={() => setCenter(spot)}>Centre</button><a className="primary-button" href={mapLink(spot)} target="_blank" rel="noreferrer noopener">Open in Maps</a></div>
    </Sheet>}
  </div>;
}

export function MessageContent({ message, me, onPollVote, onEventRsvp, onOpenProfile, onCall }: {
  message: Message;
  me: string;
  onPollVote: (pollId: number, optionId: number, selected: boolean) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onOpenProfile: (userId: string) => void;
  onCall?: (kind: "voice" | "video") => void;
}) {
  const payload = message.payload;
  if (!payload) return null;
  if (payload.kind === "media") return <Media message={message} files={payload.files} />;
  if (payload.kind === "poll") return <Poll poll={payload.poll} onVote={(optionId, selected) => onPollVote(payload.poll.id, optionId, selected)} />;
  if (payload.kind === "event") return <EventCard event={payload.event} onReply={(answer) => onEventRsvp(payload.event.id, answer)} onCall={onCall} />;
  if (payload.kind === "contact") {
    const people = payload.contacts?.length ? payload.contacts : payload.contact ? [payload.contact] : [];
    return people.length ? <Contacts people={people} me={me} onOpenProfile={onOpenProfile} /> : <div className="shared-contact-card"><small>This contact is no longer on INChat.</small></div>;
  }
  if (payload.kind === "location") {
    const { latitude, longitude } = payload;
    const spot = typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
    return <Place spot={spot} label={payload.label} accuracy={payload.accuracy ?? null} live={Boolean(payload.liveShareId)} expiresAt={payload.expiresAt} />;
  }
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
      : <span className="shared-feed-copy"><strong>Post removed</strong><small>The person who made it has taken it down.</small></span>}
  </div>;
  return null;
}
