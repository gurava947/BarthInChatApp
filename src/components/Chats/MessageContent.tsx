import { playAgain } from "../../utils/bigEmoji";
import { t } from "../../i18n";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { VoicePlayer } from "./Voice";
import { VideoStill } from "../Social/VideoStill";
import { photoCopy } from "../../utils/speed";
import { getPrefs, mayMove, usePrefs } from "../../utils/prefs";
import { clockTime, dateText } from "../../utils/listTime";
import { isCovered, isVisualFile } from "../../utils/adult";
import { loadsByItself } from "../../utils/autoDownload";
import { saveToGallery, type GalleryKind } from "../../utils/gallery";
import { discardMessage } from "../../utils/outbox";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { initialsOf, useSocial, useSocialCore } from "../Social/context";
import { Glyph } from "../Social/Glyph";
import { personName } from "../../utils/kindWords";
import { Sheet } from "./Dialogs";
import { OncePhoto } from "./OncePhoto";
import { part } from "../../utils/part";
import { EventCover } from "./share/EventCover";
import { FileBadge, FileName, fileSize } from "./share/FileBadge";
import { saveSealed, useOpenFiles } from "./useOpenFiles";
import { sealingNow } from "../../services/sealing";
import { mapLink, TileMap, type Spot } from "./share/TileMap";
import type { EventPayload, MediaFile, Message, Person, PollPayload, SharedContact } from "../../types";

const PhotoViewer = part(() => import("./PhotoViewer").then((file) => file.PhotoViewer));

const isVisual = isVisualFile;
type SharedFeed = Extract<NonNullable<Message["payload"]>, { kind: "feed" }>["post"];

/** A file on its way: light runs over it, a small figure says how much has gone, and a cross stops it. No ring. */
function Going({ message }: { message: Message }) {
  if (message.sending !== "queued") return null;
  return <><span className="going-light" aria-hidden="true" />{message.progress !== undefined && <b className="going-percent">{Math.round(message.progress * 100)}%</b>}<button type="button" className="going-stop" aria-label={t("Sending. Cancel")} onClick={(event) => { event.stopPropagation(); if (message.clientId) discardMessage(message.clientId); }}><Icon name="close" size={14} /></button></>;
}

/** A round video message: plays silently, and from the start with sound when tapped. */
function RoundVideo({ file }: { file: MediaFile }) {
  const video = useRef<HTMLVideoElement>(null);
  // Where videos may not start by themselves, the first picture waits for a tap.
  const starts = mayMove("videos");
  const [loud, setLoud] = useState(false);
  const [at, setAt] = useState(0);
  return <button type="button" className={`round-video${loud ? " is-loud" : ""}`} aria-label={loud ? t("Stop round video") : t("Play round video with sound")} onClick={() => {
    const player = video.current;
    if (!player) return;
    player.muted = loud;
    player.loop = loud;
    if (!loud) player.currentTime = 0;
    void player.play().catch(() => undefined);
    setLoud(!loud);
  }}>
    <video ref={video} src={starts ? file.url : `${file.url}#t=0.1`} muted loop autoPlay={starts} playsInline data-goes-on="" preload="metadata" onTimeUpdate={(event) => { const { currentTime, duration } = event.currentTarget; if (duration) setAt(currentTime / duration); }} onEnded={(event) => { const player = event.currentTarget; player.muted = true; player.loop = true; setLoud(false); void player.play().catch(() => undefined); }} />
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="100" strokeDasharray={`${at * 100} 100`} /></svg>
    {!loud && <span><Icon name="volumeOff" size={16} /></span>}
  </button>;
}

/** The first picture of a GIF, drawn once, so the GIF stands still until it is opened. */
function FirstFrame({ src, alt, className, style }: { src: string; alt: string; className: string; style?: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const picture = new Image();
    picture.onload = () => {
      const target = canvas.current;
      if (!target) return;
      target.width = picture.naturalWidth;
      target.height = picture.naturalHeight;
      target.getContext("2d")?.drawImage(picture, 0, 0);
    };
    picture.src = src;
    return () => { picture.onload = null; };
  }, [src]);
  return <canvas ref={canvas} style={style} className={className} role="img" aria-label={alt} />;
}

/** What an encrypted file needs in the chat: photos their lighter copy, videos a picture, sounds themselves, documents a tap. */
const needInChat = (file: MediaFile) => isVisual(file) ? "small" as const : /^(audio|image|video)\//.test(file.mimeType) ? "whole" as const : "none" as const;
function Media({ message, files: given, chatKind }: { message: Message; files: MediaFile[]; chatKind?: GalleryKind }) {
  const prefs = usePrefs();
  const [load, setLoad] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  // Photos and videos marked 18+ by their sender stay blurred until a tap, unless Show 18+ content is on.
  const [shown, setShown] = useState(false);
  const covered = isCovered(message, shown);
  const visual = given.filter(isVisual);
  // What loads by itself follows the two switches and the size set for the network now (Settings › Auto-download media).
  const held = !load && !message.sending && visual.some((file) => file.mimeType.startsWith("video/") ? !(prefs.autoLoadVideos && loadsByItself(prefs.autoDownload, "videos", file.sizeBytes)) : !(prefs.autoLoadMedia && loadsByItself(prefs.autoDownload, "photos", file.sizeBytes)));
  const files = useOpenFiles(given, (file) => held && isVisual(file) ? "none" : needInChat(file));
  const visuals = files.filter(isVisual);
  const others = files.filter((file) => !isVisual(file));
  // A photo or video someone sent is saved to the device when it is opened, in the kinds of chat that are switched on.
  const [openedFrom, setOpenedFrom] = useState<DOMRect | undefined>();
  const open = (place: number, thumbnail?: Element) => {
    setOpenedFrom(thumbnail?.getBoundingClientRect());
    const file = visuals[place];
    if (file && chatKind && message.author === "them") { if (file.sealed) void sealingNow()?.openFile(file).then((url) => saveToGallery({ ...file, url }, chatKind)).catch(() => undefined); else saveToGallery(file, chatKind); }
    setViewing(place);
  };
  // A single photo or video keeps its place before it loads: by its own shape where that is known, else a 4:3 box.
  const lone = visuals.length === 1 ? visuals[0] : undefined;
  const width = lone?.width ?? lone?.sealed?.width, height = lone?.height ?? lone?.sealed?.height;
  const shape = !lone ? undefined : width && height ? { aspectRatio: `${width} / ${height}` } : lone.url.startsWith("blob:") && !lone.sealed ? undefined : { aspectRatio: "4 / 3" };
  return <div className="shared-media-list">
    {viewing !== null && <PhotoViewer files={visual} start={viewing} from={openedFrom} onClose={() => setViewing(null)} />}
    {visuals.length > 0 && (held
      ? <button type="button" className="media-load-button" onClick={() => setLoad(true)}><Icon name="image" size={18} />{t("Load {what}", { what: visuals.length > 1 ? t("{count} items", { count: visuals.length }) : visuals[0].mimeType.startsWith("image/") ? t("photo") : t("video") })} · {fileSize(visuals.reduce((sum, file) => sum + file.sizeBytes, 0))}</button>
      : <div className={`album is-${Math.min(visuals.length, 4)}`}>
        {/* By place: a photo that has just been sent keeps its picture when the saved message takes over. */}
        {visuals.slice(0, 4).map((file, place) => <button type="button" key={place} className={`shared-media-image-link${covered ? " is-covered" : ""}`} aria-label={covered ? t("Photo or video marked 18+. Tap to show") : t("Open {name}", { name: file.name })} onClick={(event) => covered ? setShown(true) : open(place, event.currentTarget)}>
          {file.mimeType === "image/gif" && !mayMove("gifs")
            ? <><FirstFrame className="shared-media-image" src={file.url} alt={file.name} style={shape} /><b className="album-gif">{t("GIF")}</b></>
            : file.mimeType.startsWith("image/")
              ? <img className="shared-media-image" style={shape} src={photoCopy(file.url, visuals.length === 1 ? 300 : 190)} alt={file.name} loading="lazy" decoding="async" />
              : <><VideoStill className="shared-media-video" style={shape} url={file.url} still={file.still} label={file.name} /><span className="album-play"><Icon name="play" size={28} /></span></>}
          {covered && <span className="adult-cover"><Icon name="eyeOff" size={26} /><strong>18+</strong><small>{t("Tap to show")}</small></span>}
          {!covered && message.adult && place === 0 && <b className="album-adult">18+</b>}
          {place === 3 && visuals.length > 4 && <b className="album-more">+{visuals.length - 4}</b>}
        </button>)}
        <Going message={message} />
      </div>)}
    {others.map((file) => file.name.startsWith("sticker-") && file.mimeType.startsWith("image/")
      ? <span key={file.id} className={`chat-sticker moves-${file.name.split("-")[1]}`} onClick={playAgain}><img src={file.url} alt={t("Sticker")} /></span>
      : file.name.startsWith("videonote-")
        ? <div key={file.id} className="round-video-wrap"><RoundVideo file={file} /><Going message={message} /></div>
        : file.mimeType.startsWith("audio/")
          ? <div key={file.id} className="going-wrap"><VoicePlayer url={file.url} name={file.name} size={file.sizeBytes} /><Going message={message} />{message.payload?.kind === "media" && message.payload.transcript && <Transcript text={message.payload.transcript} />}</div>
          : <a className="shared-media-document" href={file.url || undefined} role={file.sealed ? "button" : undefined} tabIndex={0} onClick={file.sealed ? (event) => { event.preventDefault(); void saveSealed(file).catch(() => undefined); } : undefined} download={file.name} key={file.id} target="_blank" rel="noreferrer">
            <FileBadge name={file.name} /><span><strong><FileName name={file.name} /></strong><small>{fileSize(file.sizeBytes)}</small></span>{message.sending ? <Going message={message} /> : <Icon name="down" size={20} />}
          </a>)}
  </div>;
}

/** Words written down while a voice message was recorded, shown on request. */
function Transcript({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return <div className={`voice-transcript${open ? " is-open" : ""}`}>
    <button type="button" className="voice-transcript-toggle" aria-expanded={open} onClick={(event) => { event.stopPropagation(); setOpen(!open); }}><Icon name="language" size={15} />{t(open ? "Hide text" : "Show text")}</button>
    {open && <p>{text}</p>}
  </div>;
}

function Contacts({ people, me, onOpenProfile }: { people: SharedContact[]; me: string; onOpenProfile: (id: string) => void }) {
  const { chats, openChat } = useSocial();
  const [open, setOpen] = useState(false);
  const row = (person: SharedContact) => <div className="shared-contact-row" key={person.id}>
    <button type="button" className="shared-contact-who" onClick={() => onOpenProfile(person.id)}><MiniFace id={person.id} initials={initialsOf(person.name)} /><strong>{person.name}</strong></button>
  </div>;
  const reach = (person: SharedContact) => chats.some((chat) => chat.id === person.id) ? openChat(person.id) : onOpenProfile(person.id);
  return <div className="shared-contact-card">
    {people.slice(0, open ? people.length : 3).map(row)}
    <div className="card-actions">
      {people.length > 3 && <button type="button" onClick={() => setOpen(!open)}>{open ? t("Show less") : t("Show all {length}", { length: people.length })}</button>}
      {people.length === 1 && <button type="button" onClick={() => reach(people[0])}>{people[0].id === me || !chats.some((chat) => chat.id === people[0].id) ? t("View profile") : t("Message")}</button>}
    </div>
  </div>;
}

function Poll({ poll, onVote }: { poll: PollPayload; onVote: (optionId: number, selected: boolean) => void }) {
  const [showing, setShowing] = useState(false);
  const closed = Boolean(poll.expiresAt && Date.parse(poll.expiresAt) <= Date.now());
  const voted = poll.options.some((option) => option.selected);
  const most = Math.max(1, ...poll.options.map((option) => option.votes));
  return <div className="shared-poll-card">
    <div className="shared-poll-heading"><strong>{poll.question}</strong><small>{closed ? t("Closed") : poll.multiple ? t("Choose one or more") : t("Choose one")}</small></div>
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
      <em>{option.voters?.slice(0, 3).map((voter) => <MiniFace key={voter.id} id={voter.id} initials={initialsOf(voter.name)} />)}</em>
      <small>{option.votes}</small>
      <b className="poll-bar"><i style={{ transform: `scaleX(${voted || closed || option.votes ? option.votes / most : 0})` }} /></b>
    </button>)}</div>
    <div className="card-actions"><button type="button" disabled={!poll.totalVotes} onClick={() => setShowing(true)}>{poll.totalVotes ? t("View votes · {totalVotes}", { totalVotes: poll.totalVotes }) : t("No votes yet")}</button></div>
    {showing && <Sheet title={t("Votes")} onClose={() => setShowing(false)}>{poll.options.map((option) => <PeopleList key={option.id} title={option.text} people={option.voters ?? []} count={option.votes} />)}</Sheet>}
  </div>;
}

function PeopleList({ title, people, count }: { title: string; people: Person[]; count: number }) {
  return <section className="people-list"><h3>{title}<small>{count}</small></h3>{people.map((person) => <p key={person.id}><MiniFace id={person.id} initials={initialsOf(person.name)} />{personName(person.name, t)}</p>)}</section>;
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
  const time = (date: Date) => clockTime(date, getPrefs().language);
  const day = (date: Date) => dateText(date, { weekday: "short", day: "numeric", month: "short" }, getPrefs().language);
  const over = (ends ?? new Date(starts.getTime() + 3_600_000)).getTime() < Date.now();
  return <div className={`shared-event-card${over ? " is-over" : ""}`}>
    <CoverPhoto event={event} />
    <div className="event-top"><span className="event-day"><b>{starts.getDate()}</b>{dateText(starts, { month: "short" }, getPrefs().language)}</span><span><strong>{event.title}</strong><small>{over ? t("Finished") : ends ? t("{start} to {end}", { start: `${day(starts)}, ${time(starts)}`, end: `${ends.toDateString() === starts.toDateString() ? "" : `${day(ends)}, `}${time(ends)}` }) : `${day(starts)}, ${time(starts)}`}</small></span></div>
    {event.place && <p className="shared-event-place"><Icon name="location" size={16} />{event.place}</p>}
    {event.description && <p className="shared-event-description">{event.description}</p>}
    {event.call && !over && <button type="button" className="event-call" disabled={!onCall} onClick={() => onCall?.(event.call!)}><Icon name={event.call === "video" ? "video" : "call"} size={18} />{t(event.call === "video" ? "Start video call" : "Start voice call")}</button>}
    <div className="shared-event-actions">{([["going", "Going"], ["interested", "Maybe"], ["not_going", "Can't go"]] as const).map(([id, name]) => <button type="button" key={id} className={event.myRsvp === id ? "selected" : ""} aria-pressed={event.myRsvp === id} disabled={over} onClick={() => onReply(id)}>{t(name)}</button>)}</div>
    <div className="card-actions"><button type="button" onClick={() => setShowing(true)}>{event.rsvpCount ? t("{count} going", { count: event.going?.length ?? 0 }) : t("No replies yet")}</button>{!over && <button type="button" onClick={() => saveToCalendar(event)}>{t("Add to calendar")}</button>}</div>
    {showing && <Sheet title={event.title} onClose={() => setShowing(false)}><PeopleList title={t("Going")} people={event.going ?? []} count={event.going?.length ?? 0} /><PeopleList title={t("Maybe")} people={event.maybe ?? []} count={event.maybe?.length ?? 0} />{event.guests && <p className="tg-hint">{t("Guests are welcome.")}</p>}</Sheet>}
  </div>;
}

/** The cover photo of an event, which may be an encrypted file. */
function CoverPhoto({ event }: { event: EventPayload }) {
  const [cover] = useOpenFiles(event.coverMedia ? [event.coverMedia] : [], () => "small");
  return <EventCover name={event.cover} picture={cover?.url} />;
}

function Place({ sealed, spot, label, accuracy, live, expiresAt }: { sealed?: boolean; spot: Spot | null; label?: string; accuracy: number | null; live: boolean; expiresAt?: string | null }) {
  const { distanceUnit } = usePrefs();
  const [open, setOpen] = useState(false);
  const [center, setCenter] = useState<Spot | null>(null);
  const ended = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  const feet = distanceUnit === "imperial" || (distanceUnit === "auto" && /^en-(US|LR|MM)/.test(navigator.language));
  const near = accuracy !== null ? t("Right to about {distance} {unit}", { distance: Math.max(1, Math.round(accuracy * (feet ? 3.28084 : 1))), unit: feet ? "ft" : "m" }) : "";
  const title = label || (live ? t("Live location") : t("Location"));
  return <div className={`shared-location-card${live && !ended ? " is-live" : ""}`}>
    {spot ? <button type="button" className="location-picture" aria-label={t("Open map: {title}", { title })} onClick={() => { setCenter(spot); setOpen(true); }}>{sealed ? <span className="location-gone"><Icon name="location" size={26} />{t("Tap to load the map")}</span> : <TileMap spot={spot} zoom={15} />}</button> : <span className="location-gone"><Icon name="location" size={26} /></span>}
    <div className="shared-location-body">
      <span className="shared-location-title"><strong>{title}</strong>{live && !ended && <em>{t("LIVE")}</em>}</span>
      <small>{!spot ? (live ? t("Sharing has ended") : t("This place is not available")) : live && expiresAt ? (ended ? t("Sharing has ended") : t("Until {time}", { time: clockTime(new Date(expiresAt), getPrefs().language) })) : near}</small>
    </div>
    {spot && <div className="card-actions"><a className="shared-location-open" href={mapLink(spot)} target="_blank" rel="noreferrer noopener">{t("Open in Maps")}</a></div>}
    {open && spot && center && <Sheet title={title} className="share-sheet is-map" onClose={() => setOpen(false)}>
      <div className="location-map is-tall"><TileMap spot={center} me={spot} onMove={setCenter} pin={<span />} /></div>
      <div className="tg-sheet-actions"><button type="button" onClick={() => setCenter(spot)}>{t("Centre")}</button><a className="primary-button" href={mapLink(spot)} target="_blank" rel="noreferrer noopener">{t("Open in Maps")}</a></div>
    </Sheet>}
  </div>;
}

/** A post or a reel someone sent: its picture, and a tap opens it where it is watched, commented and liked. */
export function SharedPost({ post }: { post: SharedFeed }) {
  const { openShared } = useSocialCore();
  const [opening, setOpening] = useState(false);
  if (!post) return <div className="shared-feed-card"><span className="shared-feed-copy"><strong>{t("Post removed")}</strong><small>{t("It was taken down, or its author shares it with fewer people.")}</small></span></div>;
  const { media, authorName, caption } = post;
  const film = media?.mimeType.startsWith("video/");
  const open = () => { if (opening) return; setOpening(true); void openShared(post).finally(() => setOpening(false)); };
  return <button type="button" className={`shared-post${post.kind === "reel" ? " is-reel" : ""}${media ? "" : " is-words"}${opening ? " is-opening" : ""}`} aria-busy={opening}
    aria-label={post.kind === "reel" ? t("Open the reel by {name}", { name: authorName }) : t("Open the post by {name}", { name: authorName })} onClick={(event) => { event.stopPropagation(); open(); }}>
    {media && (film ? <VideoStill url={media.url} /> : <img src={photoCopy(media.url, 280)} alt="" loading="lazy" decoding="async" draggable={false} />)}
    {post.kind === "reel" && <span className="shared-post-mark"><Glyph name="reels" size={20} /></span>}
    {film && <span className="shared-post-play"><Icon name="play" size={26} /></span>}
    <span className="shared-post-copy"><strong>{authorName}</strong>{caption && <small>{caption}</small>}</span>
  </button>;
}

export function MessageContent({ message, me, chatKind, onPollVote, onEventRsvp, onOpenProfile, onCall }: {
  message: Message;
  me: string;
  /** What kind of chat it is in, for Save to gallery. */
  chatKind?: GalleryKind;
  onPollVote: (pollId: number, optionId: number, selected: boolean) => void;
  onEventRsvp: (eventId: number, response: "going" | "interested" | "not_going") => void;
  onOpenProfile: (userId: string) => void;
  onCall?: (kind: "voice" | "video") => void;
}) {
  const payload = message.payload;
  if (!payload) return null;
  if (payload.kind === "media" && payload.once) return <div className="going-wrap"><OncePhoto message={message} me={me} opened={payload.once.opened} /><Going message={message} /></div>;
  if (payload.kind === "media") return <Media message={message} files={payload.files} chatKind={chatKind} />;
  if (payload.kind === "poll") return <Poll poll={payload.poll} onVote={(optionId, selected) => onPollVote(payload.poll.id, optionId, selected)} />;
  if (payload.kind === "event") return <EventCard event={payload.event} onReply={(answer) => onEventRsvp(payload.event.id, answer)} onCall={onCall} />;
  if (payload.kind === "contact") {
    const people = payload.contacts?.length ? payload.contacts : payload.contact ? [payload.contact] : [];
    return people.length ? <Contacts people={people} me={me} onOpenProfile={onOpenProfile} /> : <div className="shared-contact-card"><small>{t("This contact is no longer on INChat.")}</small></div>;
  }
  if (payload.kind === "location") {
    const { latitude, longitude } = payload;
    const spot = typeof latitude === "number" && typeof longitude === "number" && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
    return <Place sealed={message.sealed} spot={spot} label={payload.label} accuracy={payload.accuracy ?? null} live={Boolean(payload.liveShareId)} expiresAt={payload.expiresAt} />;
  }
  if (payload.kind === "feed") return <SharedPost post={payload.post} />;
  return null;
}
