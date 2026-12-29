// What is inside a sealed message, and how it becomes a message of the app again. No keys and no network here.
import type { EventDraft, EventReply, MediaFile, Message, MessageKind, MessagePayload, Person, SealedFile, SharedContact } from "../types";

type Post = { id: string; kind: "post" | "reel"; authorName: string; caption: string; media: MediaFile | null };
export type SentFile = SealedFile & { id: string; name: string; mimeType: string; sizeBytes: number };
export type Content = {
  /** The message's own id, made by the sender's device; `rev` grows with each edit; `at`: when this was written. */
  mid: string; rev: number; at: number;
  /** "switch": a person turned the encryption of this chat on or off (docs/e2ee.md). */
  kind: Exclude<MessageKind, "notice"> | "switch";
  on?: boolean;
  text?: string;
  reply?: { mid?: string; id?: number; by: string; text: string };
  fwd?: { from: string; id?: string };
  edited?: boolean; adult?: boolean;
  /** Seconds after which this device forgets it. */
  ttl?: number;
  files?: SentFile[]; transcript?: string; once?: boolean;
  contacts?: SharedContact[];
  post?: Post;
  poll?: { question: string; options: string[]; multiple?: boolean };
  event?: Omit<EventDraft, "coverMediaId"> & { coverFile?: SentFile };
  place?: { latitude: number; longitude: number; accuracy: number | null; label?: string; live?: { id: string; expiresAt: string; ended?: boolean } };
};
/** One person's own additions to one message. */
export type Note = { target: string; rev: number; at: number; emoji?: string | null; votes?: number[]; rsvp?: EventReply | null; pin?: { on: boolean; at: number }; opened?: boolean };
export type Context = {
  me: string;
  name: (id: string) => string;
  /** The number the server gave a message, from the id its sender gave it. */
  idOf: (mid: string) => number | undefined;
  urlOf: (mediaId: string) => string;
};

const text = (value: unknown, most = 4000) => typeof value === "string" ? value.slice(0, most) : "";
const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
const list = <T,>(value: unknown, most = 50): T[] => Array.isArray(value) ? value.slice(0, most) as T[] : [];
/** Only pictures made by the sender's device are taken as a preview: never an address that would call another server. */
const picture = (value: unknown) => typeof value === "string" && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : undefined;

export function fileFrom(file: SentFile, context: Context): MediaFile {
  const small = file.small && typeof file.small.id === "string" && typeof file.small.key === "string" ? file.small : undefined;
  return {
    id: text(file.id, 100), name: text(file.name, 200) || "file", mimeType: text(file.mimeType, 100), sizeBytes: number(file.sizeBytes) ?? 0, url: context.urlOf(text(file.id, 100)),
    sealed: { key: text(file.key, 2000), thumb: picture(file.thumb), width: number(file.width) ?? undefined, height: number(file.height) ?? undefined, small },
  };
}

/** The part of the message that has a card of its own. */
function payloadOf(id: number, by: string, content: Content, notes: { by: string; note: Note }[], context: Context): MessagePayload {
  const people = (fits: (note: Note) => boolean): Person[] => notes.filter(({ note }) => fits(note)).map(({ by: who }) => ({ id: who, name: context.name(who) }));
  switch (content.kind) {
    case "media": {
      const files = list<SentFile>(content.files, 20).map((file) => fileFrom(file, context));
      if (!content.once) return { kind: "media", files, ...(content.transcript ? { transcript: text(content.transcript) } : {}) };
      return { kind: "media", files: [], once: { opened: notes.some(({ by: who, note }) => who !== by && note.opened === true) || !files.length } };
    }
    case "contact": {
      const contacts = list<SharedContact>(content.contacts, 20).map((one) => ({ id: text(one.id, 100), name: text(one.name, 200) }));
      return { kind: "contact", contact: contacts[0] ?? null, contacts };
    }
    case "feed": return { kind: "feed", post: content.post ? { ...content.post, media: content.post.media ? { ...content.post.media, url: context.urlOf(text(content.post.media.id, 100)) } : null } : null };
    case "poll": {
      const options = list<string>(content.poll?.options, 20).map((one, place) => {
        const voters = people((note) => list<number>(note.votes).includes(place + 1));
        return { id: place + 1, text: text(one, 300), votes: voters.length, selected: voters.some((voter) => voter.id === context.me), voters };
      });
      return { kind: "poll", poll: { id, question: text(content.poll?.question, 500), options, totalVotes: options.reduce((sum, option) => sum + option.votes, 0), expiresAt: null, multiple: content.poll?.multiple === true } };
    }
    case "event": {
      const event = content.event!;
      const going = people((note) => note.rsvp === "going");
      const maybe = people((note) => note.rsvp === "interested");
      return {
        kind: "event", event: {
          id, title: text(event.title, 200), startsAt: text(event.startsAt, 40), endsAt: event.endsAt ? text(event.endsAt, 40) : null, place: text(event.place, 200), description: text(event.description, 1000),
          rsvpCount: going.length + maybe.length, myRsvp: notes.find((one) => one.by === context.me)?.note.rsvp ?? null,
          cover: event.cover ? text(event.cover, 60) : null, coverMedia: event.coverFile ? fileFrom(event.coverFile, context) : null,
          call: event.call ?? null, remindMinutes: number(event.remindMinutes), guests: event.guests, going, maybe,
        },
      };
    }
    case "location": {
      const { live, label, ...spot } = content.place!;
      const over = live && (live.ended === true || Date.parse(live.expiresAt) <= Date.now());
      return {
        kind: "location", latitude: over ? null : number(spot.latitude), longitude: over ? null : number(spot.longitude), accuracy: over ? null : number(spot.accuracy),
        ...(label ? { label: text(label, 200) } : {}), ...(live ? { liveShareId: `sealed:${id}`, expiresAt: over && Date.parse(live.expiresAt) > Date.now() ? new Date().toISOString() : text(live.expiresAt, 40) } : {}),
      };
    }
    default: return { kind: "text" };
  }
}

type Opened = { content?: Content; notes: { by: string; note: Note }[] };
const isPlaceable = (content: Content) => (content.kind !== "poll" || content.poll) && (content.kind !== "event" || content.event) && (content.kind !== "location" || content.place);

/** The message as the chat shows it. `raw` is what the server says of it: number, sender and time are all that is taken from there. */
export function toMessage(raw: Message, by: string, opened: Opened, context: Context): Message {
  const { content } = opened;
  const notes = opened.notes;
  const shell = { id: raw.id, author: raw.author, time: raw.time, createdAt: raw.createdAt, senderName: raw.senderName, senderId: raw.senderId, clientId: raw.clientId, sealed: true as const };
  if (!content || !isPlaceable(content)) return { ...shell, text: "", kind: "text", payload: { kind: "text" } };
  if (content.kind === "switch") return { ...shell, kind: "notice", text: content.on === true ? "turned encryption on" : "turned encryption off", payload: { kind: "notice", notice: "encryption" } };
  const reply = content.reply;
  return {
    ...shell,
    text: text(content.text), kind: content.kind, payload: payloadOf(raw.id, by, content, notes, context),
    ...marksOf(notes, context),
    ...(content.edited ? { editedAt: new Date(content.at).toISOString() } : {}),
    ...(content.adult ? { adult: true } : {}),
    ...(content.fwd ? { forwardedFrom: text(content.fwd.from, 200), forwardedId: content.fwd.id ? text(content.fwd.id, 100) : null } : {}),
    replyTo: reply ? { id: (reply.mid ? context.idOf(reply.mid) : number(reply.id)) ?? 0, authorName: reply.by === context.me ? "You" : context.name(reply.by), authorId: reply.by, text: text(reply.text, 200) } : null,
  };
}

/** Reactions and the pin. The pin belongs to everyone, so the latest word counts. */
function marksOf(notes: Opened["notes"], context: Context) {
  const reactions = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const { by, note } of notes) {
    if (typeof note.emoji !== "string" || !note.emoji) continue;
    const emoji = note.emoji.slice(0, 32);
    const one = reactions.get(emoji) ?? { emoji, count: 0, mine: false };
    reactions.set(emoji, { emoji, count: one.count + 1, mine: one.mine || by === context.me });
  }
  const pin = notes.map(({ note }) => note.pin).filter((one) => one && typeof one.at === "number").sort((a, b) => b!.at - a!.at)[0];
  return { ...(reactions.size ? { reactions: [...reactions.values()] } : {}), ...(pin ? { pinned: pin.on === true } : {}) };
}

/** Reactions, votes, answers and pins that were added to an old, plain message after its chat became encrypted. */
export function withNotes(message: Message, notes: Opened["notes"], context: Context): Message {
  if (!notes.length) return message;
  const marks = marksOf(notes, context);
  const next = { ...message, ...(marks.pinned === undefined ? {} : { pinned: marks.pinned }) };
  const mine = notes.find(({ by }) => by === context.me)?.note;
  const reactions = new Map((message.reactions ?? []).map((one) => [one.emoji, { ...one }]));
  if (mine?.emoji !== undefined) for (const one of reactions.values()) if (one.mine) { one.mine = false; one.count -= 1; }
  for (const one of marks.reactions ?? []) {
    const before = reactions.get(one.emoji);
    reactions.set(one.emoji, before ? { ...before, count: before.count + one.count, mine: before.mine || one.mine } : one);
  }
  if (reactions.size) next.reactions = [...reactions.values()].filter((one) => one.count > 0);
  const voted = new Map(notes.filter(({ note }) => note.votes).map(({ by, note }) => [by, note.votes!]));
  if (message.payload?.kind === "poll" && voted.size) {
    const options = message.payload.poll.options.map((option) => {
      const voters = [...(option.voters ?? []).filter((voter) => !voted.has(voter.id)), ...[...voted].filter(([, votes]) => votes.includes(option.id)).map(([id]) => ({ id, name: context.name(id) }))];
      return { ...option, voters, votes: voters.length, selected: voters.some((voter) => voter.id === context.me) };
    });
    next.payload = { kind: "poll", poll: { ...message.payload.poll, options, totalVotes: options.reduce((sum, option) => sum + option.votes, 0) } };
  }
  const answers = new Map(notes.filter(({ note }) => note.rsvp !== undefined).map(({ by, note }) => [by, note.rsvp]));
  if (message.payload?.kind === "event" && answers.size) {
    const { event } = message.payload;
    const said = (kind: EventReply, before: Person[] = []) => [...before.filter((person) => !answers.has(person.id)), ...[...answers].filter(([, answer]) => answer === kind).map(([id]) => ({ id, name: context.name(id) }))];
    const [going, maybe] = [said("going", event.going), said("interested", event.maybe)];
    next.payload = { kind: "event", event: { ...event, going, maybe, rsvpCount: going.length + maybe.length, myRsvp: answers.has(context.me) ? answers.get(context.me) ?? null : event.myRsvp } };
  }
  return next;
}

/** The line in the chat list. */
export function previewOf(message: Message): string {
  const { payload } = message;
  if (payload?.kind === "media") {
    if (payload.once) return "📷 View once photo";
    const first = payload.files[0];
    const words = message.text ? ` · ${message.text}` : "";
    if (!first) return "Sent a file";
    if (first.name.startsWith("sticker-")) return "Sticker";
    if (first.name.startsWith("videonote-")) return "📹 Video message";
    if (first.mimeType.startsWith("image/")) return `📷 Photo${words}`;
    if (first.mimeType.startsWith("video/")) return `🎥 Video${words}`;
    if (first.mimeType.startsWith("audio/")) return "🎤 Voice message";
    return `📄 ${first.name}`;
  }
  if (payload?.kind === "poll") return `📊 ${payload.poll.question}`;
  if (payload?.kind === "event") return `📅 ${payload.event.title}`;
  if (payload?.kind === "location") return payload.liveShareId ? "📍 Live location" : "📍 Location";
  if (payload?.kind === "contact") return `👤 ${payload.contacts?.[0]?.name ?? "Contact"}`;
  if (payload?.kind === "feed") return "Shared a post";
  return message.text;
}
