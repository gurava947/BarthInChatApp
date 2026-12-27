import { useEffect, useRef, useState, type FormEvent } from "react";
import { MiniFace } from "../../Avatar/MiniFace";
import { Icon } from "../../Icon";
import { Sheet } from "../Dialogs";
import { EventCover, eventCovers } from "./EventCover";
import { ShareIcon } from "./ShareIcons";
import { TileMap, type Spot } from "./TileMap";
import { lengthText, liveChoices, longestLive, minutesUntil } from "../../../utils/livePlace";
import type { Chat, EventDraft } from "../../../types";

const problem = (cause: unknown) => cause instanceof Error ? cause.message : "That could not be sent. Try again.";

/** Runs one send: the button spins, then the sheet closes, or the reason it failed is shown. */
function useSend(onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      onClose();
    } catch (cause) {
      setError(problem(cause));
      setBusy(false);
    }
  };
  return { busy, error, setError, send };
}
function SendButton({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: string }) {
  return <button type="submit" className="primary-button share-send" disabled={busy || disabled}>{busy ? <><i className="busy-ring" /> Sending</> : children}</button>;
}

export function PollSheet({ onSend, onClose }: { onSend: (question: string, options: string[], multiple: boolean) => Promise<void>; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);
  const [tried, setTried] = useState(false);
  const { busy, error, send } = useSend(onClose);
  const given = options.map((option) => option.trim()).filter(Boolean);
  const twice = new Set(given.map((option) => option.toLowerCase())).size !== given.length;
  const write = (place: number, value: string) => setOptions((all) => {
    const next = all.map((option, index) => index === place ? value : option);
    return next.length < 8 && next[next.length - 1].trim() ? [...next, ""] : next;
  });
  const move = (place: number, by: number) => setOptions((all) => {
    const next = [...all];
    [next[place], next[place + by]] = [next[place + by], next[place]];
    return next;
  });
  return <Sheet title="New poll" className="share-sheet" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); setTried(true); if (question.trim() && given.length > 1 && !twice) void send(() => onSend(question.trim(), given, multiple)); }}>
      <label className="share-field"><span>Question</span><textarea autoFocus rows={2} maxLength={300} placeholder="Ask something" value={question} aria-invalid={tried && !question.trim()} onChange={(event) => setQuestion(event.target.value)} /></label>
      {tried && !question.trim() && <small className="field-error">Write the question.</small>}
      <fieldset className="share-options"><legend>Answers</legend>
        {options.map((option, place) => <div key={place} className="share-option">
          <input value={option} maxLength={100} placeholder={`Answer ${place + 1}`} aria-label={`Answer ${place + 1}`} onChange={(event) => write(place, event.target.value)} />
          {place > 0 && option && <button type="button" className="icon-button" aria-label={`Move answer ${place + 1} up`} onClick={() => move(place, -1)}><ShareIcon name="up" size={18} /></button>}
          {options.length > 2 && option && <button type="button" className="icon-button" aria-label={`Remove answer ${place + 1}`} onClick={() => setOptions((all) => all.filter((_, index) => index !== place))}><Icon name="close" size={17} /></button>}
        </div>)}
      </fieldset>
      {tried && given.length < 2 && <small className="field-error">Add at least two answers.</small>}
      {twice && <small className="field-error">Two answers are the same.</small>}
      <label className="share-switch"><span><strong>More than one answer</strong><small>People can pick several</small></span><input type="checkbox" role="switch" checked={multiple} onChange={(event) => setMultiple(event.target.checked)} /></label>
      {error && <p className="share-error" role="alert">{error}</p>}
      <SendButton busy={busy}>Send poll</SendButton>
    </form>
  </Sheet>;
}

const dateText = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** A moment as a date and time field wants it, in this phone's time. */
const localInput = (at: number) => { const date = new Date(at); return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const timeText = (date: Date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

export function EventSheet({ group, onSend, onClose }: { group: boolean; onSend: (event: EventDraft, cover: File | null) => Promise<void>; onClose: () => void }) {
  const [next] = useState(() => { const date = new Date(Date.now() + 3_600_000); date.setMinutes(0, 0, 0); return date; });
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [place, setPlace] = useState("");
  const [day, setDay] = useState(dateText(next));
  const [time, setTime] = useState(timeText(next));
  const [hasEnd, setHasEnd] = useState(false);
  const [endDay, setEndDay] = useState(dateText(next));
  const [endTime, setEndTime] = useState(timeText(new Date(next.getTime() + 3_600_000)));
  const [call, setCall] = useState<"" | "voice" | "video">("");
  const [remind, setRemind] = useState(30);
  const [guests, setGuests] = useState(false);
  const [cover, setCover] = useState<string>("party");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [tried, setTried] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const { busy, error, send } = useSend(onClose);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const starts = new Date(`${day}T${time}`);
  const ends = new Date(`${endDay}T${endTime}`);
  const past = starts.getTime() < Date.now();
  const badEnd = hasEnd && !(ends > starts);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!title.trim() || past || badEnd || Number.isNaN(starts.getTime())) return;
    void send(() => onSend({
      title: title.trim(), startsAt: starts.toISOString(), place: place.trim(), description: description.trim(), cover,
      ...(hasEnd ? { endsAt: ends.toISOString() } : {}), ...(call ? { call } : {}), ...(remind ? { remindMinutes: remind } : {}), ...(guests ? { guests: true } : {}),
    }, photo?.file ?? null));
  };
  return <Sheet title="New event" className="share-sheet" onClose={onClose}>
    <form onSubmit={submit}>
      <EventCover name={cover} picture={photo?.url} />
      <div className="cover-row">{eventCovers.map((name) => <button type="button" key={name} aria-label={`${name} cover`} aria-pressed={!photo && cover === name} onClick={() => { setCover(name); setPhoto(null); }}><EventCover name={name} /></button>)}
        <button type="button" aria-label="Cover from your photos" aria-pressed={Boolean(photo)} onClick={() => photoRef.current?.click()}><Icon name="image" size={20} /></button></div>
      <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) setPhoto({ file, url: URL.createObjectURL(file) }); }} />
      <label className="share-field"><span>Event name</span><input autoFocus value={title} maxLength={200} placeholder="Birthday dinner" aria-invalid={tried && !title.trim()} onChange={(event) => setTitle(event.target.value)} /></label>
      {tried && !title.trim() && <small className="field-error">Give the event a name.</small>}
      <div className="share-pair">
        <label className="share-field"><span>Starts</span><input type="date" min={dateText(new Date())} value={day} required onChange={(event) => { setDay(event.target.value); if (event.target.value > endDay) setEndDay(event.target.value); }} /></label>
        <label className="share-field"><span>Time</span><input type="time" value={time} required onChange={(event) => setTime(event.target.value)} /></label>
      </div>
      {tried && past && <small className="field-error">Choose a time that is still to come.</small>}
      <label className="share-switch"><span><strong>End time</strong></span><input type="checkbox" role="switch" checked={hasEnd} onChange={(event) => setHasEnd(event.target.checked)} /></label>
      {hasEnd && <div className="share-pair">
        <label className="share-field"><span>Ends</span><input type="date" min={day} value={endDay} required onChange={(event) => setEndDay(event.target.value)} /></label>
        <label className="share-field"><span>Time</span><input type="time" value={endTime} required aria-invalid={badEnd} onChange={(event) => setEndTime(event.target.value)} /></label>
      </div>}
      {badEnd && <small className="field-error">The event must end after it starts.</small>}
      <label className="share-field"><span>Place</span><input value={place} maxLength={200} placeholder="Where is it?" onChange={(event) => setPlace(event.target.value)} /></label>
      <label className="share-field"><span>Details</span><textarea rows={2} value={description} maxLength={1000} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="share-pick"><span>INChat call</span><div>{([["", "None"], ["voice", "Voice"], ["video", "Video"]] as const).map(([id, name]) => <button type="button" key={name} aria-pressed={call === id} onClick={() => setCall(id)}>{name}</button>)}</div></div>
      <div className="share-pick"><span>Remind</span><div>{([[0, "Off"], [15, "15 min"], [30, "30 min"], [60, "1 hour"], [1440, "1 day"]] as const).map(([id, name]) => <button type="button" key={id} aria-pressed={remind === id} onClick={() => setRemind(id)}>{name}</button>)}</div></div>
      {group && <label className="share-switch"><span><strong>Guests</strong><small>People may bring someone along</small></span><input type="checkbox" role="switch" checked={guests} onChange={(event) => setGuests(event.target.checked)} /></label>}
      {error && <p className="share-error" role="alert">{error}</p>}
      <SendButton busy={busy}>Send event</SendButton>
    </form>
  </Sheet>;
}

export function ContactsSheet({ contacts, me, onSend, onClose }: { contacts: Chat[]; me: { id: string; name: string; initials: string }; onSend: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const { busy, error, setError, send } = useSend(onClose);
  const needle = query.trim().toLowerCase();
  const people = [{ id: me.id, name: `${me.name} (you)`, initials: me.initials, bg: "var(--accent-soft)", fg: "var(--accent)" }, ...contacts].filter((person) => person.name.toLowerCase().includes(needle));
  const toggle = (id: string) => {
    if (!picked.includes(id) && picked.length >= 10) return setError("Share up to 10 contacts at once.");
    setError("");
    setPicked((all) => all.includes(id) ? all.filter((item) => item !== id) : [...all, id]);
  };
  return <Sheet title={picked.length ? `${picked.length} selected` : "Share contacts"} className="share-sheet" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); void send(() => onSend(picked)); }}>
      <input className="share-search" type="search" value={query} placeholder="Search" aria-label="Search contacts" onChange={(event) => setQuery(event.target.value)} />
      <div className="contact-pick">{people.map((person) => <button type="button" key={person.id} aria-pressed={picked.includes(person.id)} onClick={() => toggle(person.id)}>
        <MiniFace id={person.id} initials={person.initials} /><span>{person.name}</span><i>{picked.includes(person.id) && <Icon name="check" size={15} />}</i>
      </button>)}{!people.length && <p className="share-empty">No one by that name.</p>}</div>
      {error && <p className="share-error" role="alert">{error}</p>}
      <SendButton busy={busy} disabled={!picked.length}>{picked.length > 1 ? `Send ${picked.length} contacts` : "Send contact"}</SendButton>
    </form>
  </Sheet>;
}

export function LocationSheet({ onSend, onLive, onClose }: {
  onSend: (spot: Spot, accuracy: number | null, label: string) => Promise<void>;
  onLive: (minutes: number) => Promise<void>;
  onClose: () => void;
}) {
  const [me, setMe] = useState<(Spot & { accuracy: number }) | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [label, setLabel] = useState("");
  const [length, setLength] = useState<number | "until">(15);
  const [until, setUntil] = useState(() => localInput(Date.now() + 2 * 3_600_000));
  const minutes = length === "until" ? minutesUntil(Date.parse(until)) : length;
  const [trouble, setTrouble] = useState("");
  const { busy, error, send } = useSend(onClose);
  const find = (move: boolean) => {
    if (!navigator.geolocation) return setTrouble("This browser cannot find your location.");
    setTrouble("");
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const found = { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy };
      setMe(found);
      if (move) setSpot(found);
    }, (cause) => setTrouble(cause.code === 1 ? "Allow location in your browser to see where you are." : "Your location could not be found. Check that it is turned on."), { enableHighAccuracy: true, timeout: 15000, maximumAge: 20000 });
  };
  useEffect(() => { find(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const here = Boolean(me && spot && Math.abs(me.latitude - spot.latitude) < 1e-6 && Math.abs(me.longitude - spot.longitude) < 1e-6);
  return <Sheet title="Send location" className="share-sheet is-map" onClose={onClose}>
    <div className="location-map">
      {spot ? <><TileMap spot={spot} me={me} onMove={setSpot} /><button type="button" className="round-button locate-me" aria-label="Go to where I am" onClick={() => find(true)}><ShareIcon name="target" /></button></>
        : <div className="location-wait">{trouble ? <><p role="alert">{trouble}</p><button type="button" className="pill-button" onClick={() => find(true)}>Try again</button></> : <><i className="busy-ring" /> Finding you…</>}</div>}
    </div>
    <form onSubmit={(event) => { event.preventDefault(); if (spot) void send(() => onSend(spot, here ? me!.accuracy : null, label.trim())); }}>
      <label className="share-field"><input value={label} maxLength={120} placeholder="Name this place (optional)" aria-label="Name this place" onChange={(event) => setLabel(event.target.value)} /></label>
      <button type="submit" className="location-choice" disabled={busy || !spot}><span className="is-here"><Icon name="location" size={21} /></span><span><strong>{here || !spot ? "Send where I am" : "Send the pinned place"}</strong><small>{here && me ? `Right to about ${Math.max(1, Math.round(me.accuracy))} m` : "Drag the map to move the pin"}</small></span></button>
      <button type="button" className="location-choice" disabled={busy || !me || minutes === null} onClick={() => { const chosen = length === "until" ? minutesUntil(Date.parse(until)) : length; if (chosen) void send(() => onLive(chosen)); }}><span className="is-live"><ShareIcon name="timer" size={21} /></span><span><strong>Share live location</strong><small>{minutes === null ? "Choose a time within 7 days" : length === "until" ? `Until ${new Date(until).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : `They see you move for ${lengthText(length)}`}</small></span></button>
      <div className="share-pick"><span>Live for</span><div>{liveChoices.map((value) => <button type="button" key={value} aria-pressed={length === value} onClick={() => setLength(value)}>{lengthText(value)}</button>)}<button type="button" aria-pressed={length === "until"} onClick={() => setLength("until")}>Choose end</button></div>
        {length === "until" && <input type="datetime-local" className="share-until" aria-label="Share until" value={until} min={localInput(Date.now() + 60_000)} max={localInput(Date.now() + longestLive * 60_000)} onChange={(event) => setUntil(event.target.value)} />}
        <small className="share-note">Sharing pauses while INChat is closed.</small></div>
      {error && <p className="share-error" role="alert">{error}</p>}
    </form>
  </Sheet>;
}
