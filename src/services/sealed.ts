// Encrypted chats, seen from the page (docs/e2ee.md). It is loaded only when the server or this device knows of any.
// The keys and the library live in a Web Worker; this file asks it to seal and open, and keeps what is open in memory.
// It never sends a plain message in the place of one that could not be sealed: it throws, and the message waits or fails.
import type { Chat, EventDraft, FeedPost, LiveLocationShare, MediaFile, Message, MessageKind, MessagePayloadInput, SealedFile } from "../types";
import type { Json, Opened, OpenItem, Sealed, Status } from "../e2ee/engine";
import { fileFrom, previewOf, toMessage, withNotes, type Content, type Context, type Note, type SentFile } from "../e2ee/contents";
import type { FromWorker, ToWorker } from "../e2ee/worker";
import { isOn, joinMarks, marksIn, sealedAt, type Marks } from "../e2ee/marks";
import { t } from "../i18n";
import { ApiError, OfflineError, type ServerInfo } from "./api";
import { openLive, type LiveConnection } from "./live";
import { listName } from "./sealing";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
/** `turn`: which answer of the server said this, so that an older one read later (the kept chats) cannot undo a newer one. */
type Room = { chatId: string; group: boolean; others: string[]; marks: Marks; readonly on: boolean; ready: boolean; ttl: number; turn: number };
type RawPayload = { kind: "encrypted"; sealed: Sealed | null; by: string; files: string[] };
type RawMessage = Message & { notes?: { by: string; sealed: Sealed }[] };
type Known = { room: Room; by: string; raw: RawMessage; content?: Content; problem?: Message["problem"]; notes: { by: string; note: Note }[]; seal: string };

/** Fired on window when keys came in or a chat's standing changed: what is shown should be read again. */
export const sealedEvent = "inchat:sealed";

/** Said to the person. Each is short, and has its Telugu in i18n/teSealed.ts. */
const words: Record<string, string> = {
  "identity-changed": "Their security code changed. Check it before you write.",
  "no-devices": "They need to open INChat first. Try again later.",
  "new-members": "Someone new is in this group. Check who before you write.",
  "not-approved": "Approve this device first.",
  replaced: "This account was started again elsewhere. Sign in again.",
  "wrong-key": "That recovery key is not right.",
  "no-backup": "There is no backup to open.",
  "no-identity": "Try again in a moment.",
  "approval-gone": "This request has ended. Start again.",
  "not-open": "This message cannot be opened yet.",
  "plain-target": "That chat is not encrypted, so this cannot go there.",
  failed: "That did not work. Try again.",
};
/** An encrypted chat said no. `code` tells the page what the person can do about it. */
export class SealedError extends Error {
  constructor(readonly code: string, readonly users: string[] = []) { super(t(words[code] ?? words.failed)); }
}

let me = "";
let device = "";
let request: Request;
let worker: Worker | null = null;
let live: LiveConnection | null = null;
let lastAsk = 0;
let status: Status = { state: "starting", backup: false, canRecover: false, approvals: [], rooms: [] };
let changedPeople: Record<string, true> = {};
let started: Promise<void> | null = null;
let settle: () => void = () => undefined;
const asked = new Map<number, { resolve: (value: never) => void; reject: (cause: Error) => void }>();
const rooms = new Map<string, Room>();
const known = new Map<number, Known>();
const plain = new Map<number, { room: Room; message: Message }>();
const byMid = new Map<string, number>();
const names = new Map<string, string>();
const posts = new Map<string, FeedPost>();
/** Files sealed on this device that wait for their message. */
const loads = new Map<string, SentFile>();
/** A message that is tried again goes out as it was sealed the first time, so that nobody takes it for another one. */
const tried = new Map<string, { sealed: Sealed; content: Content }>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
let telling = 0;
const readAgain = () => { window.clearTimeout(telling); telling = window.setTimeout(() => window.dispatchEvent(new Event(sealedEvent)), 60); };

const context: Context = {
  get me() { return me; },
  name: (id) => id === me ? "You" : names.get(id) ?? "Someone",
  idOf: (mid) => byMid.get(mid),
  urlOf: (id) => new URL(`/api/media/${encodeURIComponent(id)}?userId=${encodeURIComponent(me)}`, window.location.origin).toString(),
};
const roomName = (room: Pick<Room, "chatId" | "group">) => room.group ? room.chatId : [me, room.chatId].sort().join(".");

// ---------- The worker ----------
function ask<T>(call: string, ...args: unknown[]): Promise<T> {
  if (!worker) return Promise.reject(new SealedError("failed"));
  const id = ++lastAsk;
  return new Promise<T>((resolve, reject) => {
    asked.set(id, { resolve: resolve as (value: never) => void, reject });
    worker!.postMessage({ kind: "ask", id, call, args } satisfies ToWorker);
  });
}
const errorOf = ({ code, users }: { code: string; users?: string[] }) => {
  if (code === "offline") return new OfflineError(t("You are offline. Check your connection and try again."));
  if (code === "identity-changed" && users?.length) void checkPeople(users);
  return new SealedError(code, users);
};

async function answerNet({ id, method, path, body }: Extract<FromWorker, { kind: "net" }>) {
  const target = worker;
  try {
    const value = await request(`/e2ee${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    target?.postMessage({ kind: "net", id, value } satisfies ToWorker);
  } catch (cause) {
    target?.postMessage({ kind: "net", id, error: { code: cause instanceof OfflineError || (cause instanceof ApiError && cause.status >= 500) ? "offline" : cause instanceof ApiError && cause.code ? cause.code : "failed" } } satisfies ToWorker);
  }
}
function heard({ data }: MessageEvent<FromWorker>) {
  if (data.kind === "net") return void answerNet(data);
  if (data.kind === "answer") {
    const waiting = asked.get(data.id);
    asked.delete(data.id);
    if (data.error) waiting?.reject(errorOf(data.error));
    else waiting?.resolve(data.value as never);
    return;
  }
  // Signed out in another page of this browser.
  if (data.kind === "wiped") { close(); return; }
  const before = status.state;
  status = data.status;
  if (status.state !== "starting") settle();
  // At the start the chats were often read whole from what this device kept: then nothing has to be fetched twice.
  const whole = before === "starting" && status.state === "ready" && !unfinished && (!rooms.size || status.rooms.every((name) => [...rooms.values()].some((room) => room.marks.length > 0 && roomName(room) === name)));
  if (data.what === "keys" || (before !== status.state && !whole)) readAgain();
  if (before === "starting" && status.state === "ready") tidyTimer = window.setTimeout(() => void tidy().catch(() => undefined), 2000);
  tell();
}

/** Opens the account's encrypted chats on this device. Safe to call again and again. */
export function openSealing(userId: string, deviceId: string, send: Request) {
  if (!deviceId || (me === userId && device === deviceId && worker)) return;
  close();
  [me, device, request] = [userId, deviceId, send];
  started = new Promise((resolve) => { settle = resolve; });
  worker = new Worker(new URL("../e2ee/worker.ts", import.meta.url), { type: "module", name: "inchat-keys" });
  worker.onmessage = heard;
  worker.postMessage({ kind: "open", userId, deviceId } satisfies ToWorker);
  live = openLive(userId);
  live.on("e2ee:sync", syncSoon);
  live.on("connect", syncSoon);
  // Live updates can be missed. While two devices are being introduced nobody should wait for one, and for a minute after:
  // that is when the older device hands over the keys of the chats so far. Every 2 s then, so the older messages open at once.
  window.addEventListener("online", syncSoon);
  let introducedAt = 0;
  watching = window.setInterval(() => {
    if (status.approvals.some((one) => one.phase !== "done" && one.phase !== "cancelled")) introducedAt = Date.now();
    if (!document.hidden && (Date.now() - introducedAt < 60_000 || Date.now() - syncedAt > 60_000)) syncSoon();
  }, 2000);
}
/** Something was shown closed while the keys were not ready yet. */
let unfinished = false;
let watching = 0;
let syncedAt = 0;
let syncTimer = 0;
let syncing = false;
let syncAgain = false;
/** Fetches what waits for this device. While one round is under way, any number of calls make one more. */
const syncSoon = () => {
  if (syncing) { syncAgain = true; return; }
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncing = true;
    syncedAt = Date.now();
    const done = () => { syncing = false; if (syncAgain) { syncAgain = false; syncSoon(); } };
    void ask("sync").then(recheck, () => undefined).then(done, done);
  }, 40);
};

let tidyTimer = 0;
const tidiedName = () => `inchat-sealed-tidied-${me}`;
/** What was deleted while this device was away leaves its store too: the newest messages are asked about at every start, all of them once a day. */
async function tidy() {
  const mine = me;
  const ids = await ask<number[]>("keptIds");
  const whole = Date.now() - Number(localStorage.getItem(tidiedName()) ?? 0) > 86_400_000;
  for (let at = 0; at < (whole ? ids.length : Math.min(500, ids.length)); at += 500) {
    const { gone } = await request("/messages/gone", { method: "POST", body: JSON.stringify({ userId: mine, messageIds: ids.slice(at, at + 500) }) }) as { gone: number[] };
    if (me !== mine) return;
    if (gone.length) await forgetMessages(gone);
  }
  if (whole) localStorage.setItem(tidiedName(), String(Date.now()));
}

function close() {
  window.clearInterval(watching);
  window.clearTimeout(tidyTimer);
  window.removeEventListener("online", syncSoon);
  worker?.terminate();
  live?.close();
  worker = null;
  live = null;
  me = device = "";
  for (const { reject } of asked.values()) reject(new SealedError("failed"));
  for (const map of [asked, rooms, known, plain, byMid, names, posts, loads, tried]) map.clear();
  for (const address of opened.values()) void address.then((url) => URL.revokeObjectURL(url), () => undefined);
  opened.clear();
  changedPeople = {};
  unfinished = false;
  watched = [];
  status = { state: "starting", backup: false, canRecover: false, approvals: [], rooms: [] };
  tell();
}
/** Signing out: the keys and everything that was opened leave this device. */
export async function wipeSealing(userId: string) {
  if (me === userId && worker) {
    worker.postMessage({ kind: "close" } satisfies ToWorker);
    await new Promise((resolve) => setTimeout(resolve, 60));
    close();
  }
  localStorage.removeItem(listName(userId));
  localStorage.removeItem(`inchat-reminded-${userId}`);
  localStorage.removeItem(`inchat-sealed-tidied-${userId}`);
  const { wipeStore } = await import("../e2ee/store");
  await wipeStore(userId);
}

/** Waits for the keys to be ready, but not for ever: without a connection the message waits in the outbox instead. */
async function ready() {
  if (status.state !== "starting") return;
  await Promise.race([started, new Promise((resolve) => setTimeout(resolve, 12_000))]);
  if (status.state === "starting") { syncSoon(); throw new OfflineError(t("You are offline. Check your connection and try again.")); }
}

// ---------- Which chats are encrypted. This device remembers it, and the server cannot take it back. ----------
type Listed = Record<string, number | Marks>;
const listed = (): Listed => { try { return JSON.parse(localStorage.getItem(listName(me)) ?? "{}") as Listed; } catch { return {}; } };
function remember({ chatId, marks }: Room) {
  if (!marks.length || marks[0] === Infinity) return;
  const list = listed();
  if (marksIn(list[chatId]).join() !== marks.join()) localStorage.setItem(listName(me), JSON.stringify({ ...list, [chatId]: marks }));
}
/** Whether a person in the chat said in a sealed message, opened here, that its encryption goes off. */
const saidOff = (id: number) => { const one = known.get(id); return one?.content?.kind === "switch" && one.content.on === false && (!one.problem || one.problem === "restored"); };
/** The messages of this chat in which somebody turned it on again, as far as they were opened here: each stands right after such a start. */
const saidOn = (chatId: string) => [...known.values()].filter((one) => one.room.chatId === chatId && one.content?.kind === "switch" && one.content.on === true).map((one) => one.raw.id - 1);
/** Works out the turns of a chat again, once more of its messages are open. */
function settleRoom(room: Room, said: Marks = room.marks) {
  const marks = joinMarks(room.marks, said, saidOff, saidOn(room.chatId));
  if (marks.length) room.marks = marks;
  remember(room);
}
function noteRoom(chat: Chat, list: Listed, turn: number): Room {
  names.set(chat.id, chat.name);
  for (const one of chat.group?.members ?? []) names.set(one.id, one.name);
  // An older answer read late, such as the chats kept on this device, would put back an old "not ready" and the next message would go plain.
  const newer = rooms.get(chat.id);
  if (newer && newer.turn > turn) return newer;
  const local = marksIn(list[chat.id]);
  const others = chat.group ? chat.group.members.map((one) => one.id).filter((id) => id !== me) : [chat.id];
  // Another device of this account may know it too, when the server does not say so.
  const said = chat.sealed?.marks ?? (chat.sealed?.on ? [chat.sealed.after] : []);
  const marks = joinMarks(local, said, saidOff, saidOn(chat.id));
  if (!marks.length && status.rooms.includes(roomName({ chatId: chat.id, group: Boolean(chat.group) }))) marks.push(Infinity);
  const room: Room = { chatId: chat.id, group: Boolean(chat.group), others, marks, get on() { return isOn(this.marks); }, ready: Boolean(chat.sealed?.ready), ttl: chat.disappearSeconds ?? 0, turn };
  rooms.set(chat.id, room);
  remember(room);
  return room;
}
/** Makes a chat encrypted from here on, when everyone in it can read it that way. Throws only if it is encrypted already and cannot be written to. */
async function begin(room: Room, must = false): Promise<boolean> {
  if (room.on) return true;
  // Somebody turned it off: nothing but a person's choice (turnOn) turns it on again. What has to go sealed still does.
  if (room.marks.length) return must;
  if (!room.ready && !must) return false;
  // Everyone here has keys. While this device's keys are still opening, the message waits for them: it does not go plain.
  await ready();
  // This device is not approved, or cannot keep keys: it writes as before, and the chat stays as it was.
  if (status.state !== "ready" && !must) return false;
  // No connection for the check is not a no: the message waits in the outbox and is tried again.
  if (!must && !await ask<boolean>("canSeal", room.others).catch((cause) => { if (cause instanceof OfflineError) throw cause; return false; })) return false;
  let answer: { after: number; marks?: Marks };
  try {
    answer = await request<{ after: number; marks?: Marks }>("/e2ee/chats", { method: "POST", body: JSON.stringify({ chatId: room.chatId }) });
  } catch (cause) {
    // Someone's keys are not there after all. The chat goes on as it was: it has never been encrypted.
    if (!must && cause instanceof ApiError && cause.status === 409) { room.ready = false; return false; }
    throw cause;
  }
  settleRoom(room, answer.marks ?? [answer.after]);
  readAgain();
  return true;
}
const switchWords = { on: "🔒 Encryption was turned on", off: "🔓 Encryption was turned off" };
/** A person ends the encryption of a chat. The others' devices believe the sealed message that says so, and show it. */
export async function turnOff(chatId: string) {
  const room = rooms.get(chatId);
  if (!room?.on) return;
  const content: Content = { kind: "switch", on: false, text: switchWords.off, mid: crypto.randomUUID(), rev: 0, at: Date.now() };
  const sealed = await sealFor(room, content);
  const answer = await request<{ id: number; createdAt: string; marks: Marks }>("/e2ee/chats/off", { method: "POST", body: JSON.stringify({ chatId, sealed, clientId: content.mid }) });
  await ask("keepSent", roomName(room), answer.id, sealed, content).catch(() => undefined);
  room.marks = [...room.marks, answer.id];
  remember(room);
  readAgain();
}
/** A person turns it on again, and tells the others with the first sealed message. */
export async function turnOn(chatId: string) {
  const room = rooms.get(chatId);
  if (!room || room.on) return;
  await ready();
  if (status.state !== "ready") throw new SealedError("not-approved");
  if (!await ask<boolean>("canSeal", room.others)) throw new SealedError("no-devices");
  const again = room.marks.length > 0;
  const answer = await request<{ after: number; marks: Marks }>("/e2ee/chats", { method: "POST", body: JSON.stringify({ chatId, again: true }) });
  settleRoom(room, answer.marks);
  if (again) await sendContent(room, { kind: "switch", on: true, text: switchWords.on });
  readAgain();
}
/** Whether what is sent to this chat now goes encrypted. A chat that can become encrypted does so here. */
export async function willSeal(chatId: string, must = false): Promise<boolean> {
  const room = rooms.get(chatId);
  if (!room) return false;
  return begin(room, must);
}
/** Whether the chat has been read here, so that it is known what goes into it. */
export const knows = (userId: string, chatId: string) => me === userId && rooms.has(chatId);
/** For a message row: whether this chat is encrypted, as far as this device knows. */
export const isSealedChat = (chatId: string) => rooms.get(chatId)?.on === true;

// ---------- Reading ----------
const itemOf = (room: Room, raw: RawMessage): OpenItem => {
  const payload = raw.payload as unknown as RawPayload | undefined;
  const sealed = payload?.kind === "encrypted";
  return { id: raw.id, room: roomName(room), by: sealed ? payload.by : raw.senderId ?? (raw.author === "me" ? me : room.chatId), ...(sealed && payload.sealed ? { sealed: payload.sealed } : {}), ...(raw.notes?.length ? { notes: raw.notes } : {}) };
};
const sealOf = (raw: RawMessage) => {
  const payload = raw.payload as unknown as RawPayload | undefined;
  return `${payload?.kind === "encrypted" ? payload.sealed?.ciphertext ?? "" : ""}|${(raw.notes ?? []).map((note) => `${note.by}:${note.sealed.ciphertext}`).join("|")}`;
};
const isEncrypted = (raw: Message) => (raw.kind as string) === "encrypted";

/** Opens these messages of a chat, those that this device has not opened yet, and gives them back as the chat shows them. */
async function openAll(items: { room: Room; raw: RawMessage }[]) {
  const wanted = items.filter(({ raw }) => (isEncrypted(raw) || raw.notes?.length) && (known.get(raw.id)?.seal !== sealOf(raw) || known.get(raw.id)?.problem === "waiting"));
  if (!wanted.length) return;
  const quick = status.state === "starting";
  const answers = await Promise.race([
    ask<Opened[]>(quick ? "openKept" : "open", wanted.map(({ room, raw }) => itemOf(room, raw))).catch(() => [] as Opened[]),
    // The chat list never waits long for this. What is missing comes with the next reading.
    ...(quick ? [new Promise<Opened[]>((resolve) => setTimeout(resolve, 1500, []))] : []),
  ]);
  const found = new Map(answers.map((answer) => [answer.id, answer]));
  let missing = false;
  for (const { room, raw } of wanted) {
    const answer = found.get(raw.id);
    const before = known.get(raw.id);
    const content = answer?.content as Content | undefined ?? before?.content;
    const problem = isEncrypted(raw) ? answer ? answer.problem ?? (answer.unproven ? "restored" : answer.notesRefused ? "notes" : undefined) : "waiting" : answer?.notesRefused ? "notes" : undefined;
    if (problem === "waiting" || answer?.notesWaiting) missing = true;
    known.set(raw.id, { room, raw, by: itemOf(room, raw).by, content, problem, notes: answer ? answer.notes.map(({ by, content }) => ({ by, note: content as unknown as Note })) : before?.notes ?? [], seal: answer?.notesWaiting ? "" : sealOf(raw) });
    if (content?.mid) byMid.set(content.mid, raw.id);
  }
  if (missing && quick) unfinished = true;
  if (missing && !quick) syncSoon();
}

/** Something plain in an encrypted chat: only the lines that the server itself writes may be there, and they say what they are. */
const isServerLine = (raw: Message) => raw.kind === "notice" || raw.automatic === true;
function shown(room: Room, raw: RawMessage): Message {
  if (!isEncrypted(raw)) {
    if (sealedAt(room.marks, raw.id) && !isServerLine(raw)) return { id: raw.id, author: raw.author, text: "", time: raw.time, createdAt: raw.createdAt, senderId: raw.senderId, senderName: raw.senderName, kind: "text", payload: { kind: "text" }, problem: "plain" };
    const { notes: _, ...message } = raw;
    plain.set(raw.id, { room, message });
    const noted = known.get(raw.id)?.notes;
    if (!noted?.length) return message;
    try { return withNotes(message, noted, context); } catch { return { ...message, problem: "notes" }; }
  }
  const one = known.get(raw.id);
  let message: Message;
  // What another person's app put inside may be anything: a broken message must not take the chat with it.
  try { message = toMessage(raw, one?.by ?? "", { content: one?.content, notes: one?.notes ?? [] }, context); } catch { return { ...toMessage(raw, one?.by ?? "", { notes: [] }, context), problem: "changed" }; }
  return one?.problem ? { ...message, problem: one.problem } : one ? message : { ...message, problem: "waiting" };
}

const problemLine = (message: Message) => message.problem && !message.text && message.payload?.kind === "text" ? t(problemWords[message.problem]) : "";
export const problemWords: Record<NonNullable<Message["problem"]>, string> = {
  waiting: "Waiting for this message",
  changed: "This message was changed on the way, so it is not shown.",
  replayed: "This is a copy of an older message, so it is not shown.",
  untrusted: "This came from a device that is not confirmed.",
  restored: "Restored with your keys",
  plain: "This message was not encrypted, so it is not shown.",
  notes: "A reaction or answer here could not be checked.",
};

/** The chats of an answer from the server, with their encrypted messages opened. */
/** `turn`: the higher, the newer the answer; 0 for the chats kept on this device. */
export async function openChats(chats: Chat[], people: { id: string; name: string }[] = [], turn = 0): Promise<Chat[]> {
  for (const one of people) names.set(one.id, one.name);
  const list = listed();
  const all = chats.map((chat) => ({ chat, room: noteRoom(chat, list, turn) }));
  // Where the server says that somebody ended it, the words in which they did so are opened too, however long ago that was.
  const endings = ({ chat, room }: (typeof all)[number]) => (chat.sealed?.offs ?? []).filter(({ id }) => !room.marks.includes(id) && !chat.messages.some((raw) => raw.id === id))
    .map(({ id, by, sealed, createdAt }) => ({ room, raw: { id, author: by === me ? "me" : "them", text: "", time: "", createdAt, senderId: by, kind: "encrypted", payload: { kind: "encrypted", by, sealed, files: [] } } as unknown as RawMessage }));
  await openAll(all.flatMap((one) => one.room.marks.length ? [...endings(one), ...one.chat.messages.map((raw) => ({ room: one.room, raw }))] : []));
  for (const { chat, room } of all) if (room.marks.length) settleRoom(room, chat.sealed?.marks);
  return all.map(({ chat, room }) => {
    if (!room.marks.length) {
      for (const message of chat.messages) plain.set(message.id, { room, message });
      return chat;
    }
    const messages = chat.messages.map((raw) => shown(room, raw));
    const last = messages[messages.length - 1];
    const preview = last && (last.sealed || last.problem) ? problemLine(last) || (last.kind === "notice" ? `${last.author === "me" ? t("You") : last.senderName ?? chat.name} ${t(last.text)}` : previewOf(last)) : chat.preview;
    return { ...chat, messages, preview, sealed: { ...chat.sealed, on: room.on, off: !room.on, after: room.marks[0], ready: room.ready } };
  });
}
/** An older page of one chat. */
export async function openPage(chatId: string, messages: Message[]): Promise<Message[]> {
  const room = rooms.get(chatId);
  if (!room?.marks.length) return messages;
  await openAll(messages.map((raw) => ({ room, raw })));
  return messages.map((raw) => shown(room, raw));
}
export const learnPosts = (list: FeedPost[]) => { for (const post of list) posts.set(post.id, post); };
/** This person's own live places, which the server does not know as such. */
export const liveShares = (): LiveLocationShare[] => [...known.values()].flatMap(({ by, raw, room, content }) => {
  const place = content?.place;
  if (by !== me || !place?.live || place.live.ended || Date.parse(place.live.expiresAt) <= Date.now()) return [];
  return [{ id: `sealed:${raw.id}`, senderId: me, recipientId: room.chatId, latitude: place.latitude, longitude: place.longitude, accuracy: place.accuracy, createdAt: raw.createdAt, updatedAt: null, expiresAt: place.live.expiresAt }];
});

// ---------- Writing ----------
async function sealFor(room: Room, content: object, type?: string) {
  await ready();
  return ask<Sealed>("seal", roomName(room), room.others, room.group, content as Json, ...(type ? [type] : []));
}
function fileOf(id: string) {
  const file = loads.get(id);
  // It went up before the chat was encrypted: it has to go again, sealed.
  if (!file) throw new SealedError("file-again");
  return file;
}
/** The parts of a new message, from what the page asks the server for in a chat that is not encrypted. */
function contentOf(kind: MessageKind, body: string, payload?: MessagePayloadInput): Omit<Content, "mid" | "rev" | "at"> {
  const text = body.trim();
  if (kind === "text") return { kind, text };
  if (!payload) throw new SealedError("failed");
  if (kind === "media" && "mediaIds" in payload) return { kind, text, files: payload.mediaIds.map(fileOf), ...(payload.transcript ? { transcript: payload.transcript } : {}), ...(payload.once ? { once: true } : {}) };
  if (kind === "contact") {
    const ids = "contactIds" in payload ? payload.contactIds : "contactId" in payload ? [payload.contactId] : [];
    return { kind, text, contacts: ids.map((id) => ({ id, name: id === me ? names.get(me) ?? "" : names.get(id) ?? "" })) };
  }
  if (kind === "feed" && "postId" in payload) {
    const post = posts.get(payload.postId);
    if (!post) throw new SealedError("failed");
    return { kind, text, post: { id: post.id, kind: post.kind, authorName: post.authorName, caption: post.caption.slice(0, 300), media: post.media } };
  }
  if (kind === "poll" && "question" in payload) return { kind, text, poll: { question: payload.question.trim(), options: payload.options.map((one) => one.trim()).filter(Boolean), multiple: payload.multiple === true } };
  if (kind === "event" && "title" in payload) {
    const { coverMediaId, ...event } = payload as EventDraft;
    return { kind, text, event: { ...event, ...(coverMediaId ? { coverFile: fileOf(coverMediaId) } : {}) } };
  }
  if (kind === "location" && "latitude" in payload) return { kind, text, place: { latitude: payload.latitude, longitude: payload.longitude, accuracy: payload.accuracy ?? null, ...(payload.label ? { label: payload.label } : {}) } };
  throw new SealedError("failed");
}
const filesIn = (content: Content) => [...(content.files ?? []), ...(content.event?.coverFile ? [content.event.coverFile] : [])].flatMap((file) => [file.id, ...(file.small ? [file.small.id] : [])]);

async function sendContent(room: Room, part: Omit<Content, "mid" | "rev" | "at">, clientId?: string) {
  const mid = clientId ?? crypto.randomUUID();
  let attempt = tried.get(mid);
  if (!attempt) {
    const content: Content = { ...part, mid, rev: 0, at: Date.now(), ...(room.ttl ? { ttl: room.ttl } : {}) };
    attempt = { content, sealed: await sealFor(room, content) };
    tried.set(mid, attempt);
  }
  const { content, sealed } = attempt;
  const mediaIds = filesIn(content);
  const answer = await request<{ id: number; createdAt: string; repeated?: boolean }>("/messages", {
    method: "POST",
    body: JSON.stringify({ senderId: me, recipientId: room.chatId, body: "", kind: "encrypted", payload: { sealed, ...(mediaIds.length ? { mediaIds } : {}) }, clientId: mid }),
  });
  tried.delete(mid);
  for (const id of mediaIds) loads.delete(id);
  // Sent before, under another seal, when the app was closed too early: that one counts, and is opened like any other.
  if (!answer.repeated) await ask("keepSent", roomName(room), answer.id, sealed, content).catch(() => undefined);
  return { id: answer.id, createdAt: answer.createdAt };
}
export async function send(chatId: string, body: string, kind: MessageKind, payload?: MessagePayloadInput, extra: { clientId?: string; replyToId?: number } = {}) {
  const room = rooms.get(chatId)!;
  const quoted = extra.replyToId ? known.get(extra.replyToId) : undefined;
  const old = extra.replyToId ? plain.get(extra.replyToId) : undefined;
  const reply = quoted?.content
    ? { mid: quoted.content.mid, by: quoted.by, text: previewOf(shown(quoted.room, quoted.raw)).slice(0, 160) }
    : old ? { id: old.message.id, by: old.message.author === "me" ? me : old.message.senderId ?? chatId, text: previewOf(old.message).slice(0, 160) } : undefined;
  return sendContent(room, { ...contentOf(kind, body, payload), ...(reply ? { reply } : {}) }, extra.clientId);
}

/** Whether this message is one that only this device can change: it is encrypted, or stands in an encrypted chat. */
export const handles = (messageId: number) => isEncrypted(known.get(messageId)?.raw ?? {} as Message) || Boolean(plain.get(messageId)?.room.on);
const place = (messageId: number) => {
  const one = known.get(messageId);
  if (one && isEncrypted(one.raw)) { if (!one.content) throw new SealedError("not-open"); return { room: one.room, target: one.content.mid }; }
  const old = plain.get(messageId);
  if (!old) throw new SealedError("not-open");
  return { room: old.room, target: `id:${messageId}` };
};
/** Changes of one message go one after the other, so that each has a number of its own. */
const lines = new Map<number, Promise<unknown>>();
function inLine<T>(messageId: number, work: () => Promise<T>): Promise<T> {
  const next = (lines.get(messageId) ?? Promise.resolve()).then(work, work);
  const settled = next.catch(() => undefined).then(() => { if (lines.get(messageId) === settled) lines.delete(messageId); });
  lines.set(messageId, settled);
  return next;
}
/** Puts new contents in the place of one's own message. */
export const change = (messageId: number, update: (content: Content) => Partial<Content>) => inLine(messageId, async () => {
  const one = known.get(messageId);
  if (!one?.content || one.by !== me) throw new SealedError("not-open");
  const content: Content = { ...one.content, ...update(one.content), rev: one.content.rev + 1, at: Date.now() };
  const sealed = await sealFor(one.room, content);
  await request(`/messages/${messageId}/sealed`, { method: "PUT", body: JSON.stringify({ userId: me, sealed }) });
  known.set(messageId, { ...one, content });
  await ask("keepSent", roomName(one.room), messageId, sealed, content).catch(() => undefined);
});
/** Adds to a message what is this person's own: a reaction, a vote, an answer, a pin. */
export const note = (messageId: number, update: (note: Partial<Note>) => Partial<Note>) => inLine(messageId, async () => {
  const { room, target } = place(messageId);
  const before = known.get(messageId)?.notes.find(({ by }) => by === me)?.note;
  const next: Note = { ...before, ...update(before ?? {}), target, rev: (before?.rev ?? -1) + 1, at: Date.now() };
  const sealed = await sealFor(room, next, "inchat.note");
  await request(`/messages/${messageId}/note`, { method: "PUT", body: JSON.stringify({ userId: me, sealed }) });
  const one = known.get(messageId);
  if (one) one.notes = [...one.notes.filter(({ by }) => by !== me), { by: me, note: next }];
});
export const vote = (messageId: number, option: number, on: boolean) => {
  const old = plain.get(messageId)?.message.payload;
  const multiple = known.get(messageId)?.content?.poll?.multiple ?? (old?.kind === "poll" && old.poll.multiple);
  const had = old?.kind === "poll" ? old.poll.options.filter((one) => one.selected).map((one) => one.id) : [];
  return note(messageId, ({ votes = had }) => ({ votes: on ? multiple ? [...new Set([...votes, option])] : [option] : votes.filter((one) => one !== option) }));
};

/** Opens a message here and seals it again for another chat. An encrypted message does not go into a chat that is not. */
export async function forward(messageId: number, chatId: string): Promise<{ id: number } | null> {
  const one = known.get(messageId);
  const old = plain.get(messageId);
  const target = rooms.get(chatId);
  if (!target) throw new SealedError("failed");
  const sealed = await begin(target);
  if (!sealed) { if (one && isEncrypted(one.raw)) throw new SealedError("plain-target"); return null; }
  if (one && isEncrypted(one.raw)) {
    if (!one.content || one.content.once) throw new SealedError("not-open");
    const { kind, text, files, transcript, post, place: spot, adult, fwd } = one.content;
    if (!["text", "media", "feed", "location"].includes(kind) || spot?.live) throw new SealedError("failed");
    const copies = files && await Promise.all(files.map(async (file) => {
      const shownFile = fileFrom(file, context);
      return resend(new File([await (await fetch(await openFile(shownFile))).blob()], file.name, { type: file.mimeType }));
    }));
    return sendContent(target, { kind, text, ...(copies ? { files: copies } : {}), ...(transcript ? { transcript } : {}), ...(post ? { post } : {}), ...(spot ? { place: spot } : {}), ...(adult ? { adult } : {}), fwd: fwd ?? { from: one.by === me ? myName() : context.name(one.by), id: one.by } });
  }
  if (!old) throw new SealedError("not-open");
  const { message } = old;
  const from = message.forwardedFrom ? { from: message.forwardedFrom, ...(message.forwardedId ? { id: message.forwardedId } : {}) } : { from: message.author === "me" ? myName() : message.senderName ?? context.name(old.room.chatId), id: message.author === "me" ? me : message.senderId ?? old.room.chatId };
  const { payload } = message;
  const card: Partial<Content> = payload?.kind === "media" ? { files: await Promise.all(payload.files.map(async (file) => resend(new File([await (await fetch(file.url)).blob()], file.name, { type: file.mimeType })))), ...(payload.transcript ? { transcript: payload.transcript } : {}) }
    : payload?.kind === "feed" && payload.post ? { post: payload.post }
      : payload?.kind === "location" && payload.latitude !== null && payload.longitude !== null ? { place: { latitude: payload.latitude, longitude: payload.longitude, accuracy: payload.accuracy, ...(payload.label ? { label: payload.label } : {}) } } : {};
  if (message.kind === "notice") throw new SealedError("failed");
  return sendContent(target, { kind: message.kind, text: message.text, ...card, ...(message.adult ? { adult: true } : {}), fwd: from });
}
const myName = () => names.get(me) ?? "";
export const setMyName = (name: string) => names.set(me, name);

// ---------- Files ----------
let upload: (file: File) => Promise<MediaFile> = () => Promise.reject(new SealedError("failed"));
export const setUpload = (work: typeof upload) => { upload = work; };
/** For the lighter copy itself, which needs no copy of its own. */
export const withoutLooks = { sealFile: (file: File) => sealFile(file, false) } as unknown as typeof import("./sealed");
async function resend(file: File) { return fileOf((await upload(file)).id); }
/** Seals a file for upload. What the server stores is unreadable bytes under a name that says nothing. */
export async function sealFile(file: File, withLooks = true): Promise<{ file: File; keep: (saved: MediaFile, small?: { id: string; key: string; mimeType: string }) => MediaFile; looks: Pick<SealedFile, "thumb" | "width" | "height">; small?: Blob }> {
  const { looksOf } = await import("../e2ee/pictures");
  const { small, ...looks } = withLooks ? await looksOf(file) : {};
  const { bytes, key } = await ask<{ bytes: Uint8Array; key: string }>("sealFile", new Uint8Array(await file.arrayBuffer()));
  return {
    file: new File([bytes as BlobPart], "sealed.bin", { type: "application/octet-stream" }), looks, small,
    keep(saved, lighter) {
      const sent: SentFile = { id: saved.id, name: file.name, mimeType: file.type, sizeBytes: file.size, key, ...looks, ...(lighter ? { small: lighter } : {}) };
      loads.set(saved.id, sent);
      // Shown from here, not loaded back.
      if (/^(image|video|audio)\//.test(file.type)) opened.set(saved.id, Promise.resolve(URL.createObjectURL(file)));
      return fileFrom(sent, context);
    },
  };
}
/** Files opened in this visit, by id. They live in memory and go with the page. */
const opened = new Map<string, Promise<string>>();
/** Anything a browser would run as a page is offered as a download only. */
const safeType = (type: string) => /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(webm|mpeg|ogg|mp4|wav)|application\/pdf)$/.test(type) ? type : "application/octet-stream";
/** The sealed bytes, in pieces small enough for one answer of a hosted server. */
const piece = 4 * 1024 * 1024;
async function load(id: string) {
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let total = Infinity; size < total;) {
    const answer = await fetch(context.urlOf(id), { headers: { Range: `bytes=${size}-${size + piece - 1}` } }).catch(() => { throw new OfflineError(t("You are offline. Check your connection and try again.")); });
    if (!answer.ok) throw new SealedError("failed");
    const part = new Uint8Array(await answer.arrayBuffer());
    parts.push(part);
    size += part.length;
    total = answer.status === 206 ? Number(answer.headers.get("content-range")?.split("/")[1]) || size : size;
    if (!part.length) break;
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}
/** An address of the opened file on this device. `small`: the lighter copy will do. */
export function openFile(file: MediaFile, small = false): Promise<string> {
  const from = small && file.sealed?.small ? file.sealed.small : { id: file.id, key: file.sealed?.key ?? "", mimeType: file.mimeType };
  let address = opened.get(from.id);
  if (!address) {
    address = (async () => {
      const bytes = await ask<Uint8Array>("openFile", await load(from.id), from.key);
      return URL.createObjectURL(new Blob([bytes as BlobPart], { type: safeType(from.mimeType) }));
    })();
    opened.set(from.id, address);
    address.catch(() => opened.delete(from.id));
  }
  return address;
}

/** A view-once photo: it is shown one time, the sender hears of it, and what opens it leaves this device and the server. */
export async function openOnce(messageId: number): Promise<{ url: string; caption: string }> {
  const one = known.get(messageId);
  const file = one?.content?.files?.[0];
  if (!one?.content || !file || one.by === me || one.notes.some(({ by, note: mine }) => by === me && mine.opened)) throw new SealedError("not-open");
  const url = await openFile(fileFrom(file, context));
  await note(messageId, () => ({ opened: true }));
  const caption = one.content.text ?? "";
  one.content = { ...one.content, files: [], text: "" };
  await ask("forget", messageId, { files: [], text: "" });
  opened.delete(file.id);
  void request(`/messages/${messageId}/opened`, { method: "POST", body: JSON.stringify({ userId: me }) }).catch(() => undefined);
  return { url, caption };
}

// ---------- Live places ----------
export async function startLive(chatId: string, spot: { latitude: number; longitude: number; accuracy: number | null }, minutes: number) {
  const expiresAt = new Date(Date.now() + minutes * 60_000).toISOString();
  const content = { kind: "location" as const, place: { ...spot, live: { id: crypto.randomUUID(), expiresAt } } };
  const mid = crypto.randomUUID();
  const { id, createdAt } = await sendContent(rooms.get(chatId)!, content, mid);
  // Known at once: the first move may come before the chat is read again.
  if (!known.has(id)) known.set(id, { room: rooms.get(chatId)!, by: me, raw: { id, author: "me", text: "", time: "", createdAt, kind: "encrypted" as never }, content: { ...content, mid, rev: 0, at: Date.now() }, notes: [], seal: "" });
  return { shareId: `sealed:${id}`, expiresAt };
}
const idOfShare = (shareId: string) => shareId.startsWith("sealed:") ? Number(shareId.slice(7)) : 0;
export const isSealedShare = (shareId: string) => idOfShare(shareId) > 0;
export const moveLive = (shareId: string, spot: { latitude: number; longitude: number; accuracy: number | null }) => change(idOfShare(shareId), ({ place: before }) => ({ place: { ...before!, ...spot } }));
/** The last place goes from the message too. */
export const endLive = (shareId: string) => change(idOfShare(shareId), ({ place: before }) => ({ place: { ...before!, latitude: 0, longitude: 0, accuracy: null, live: { ...before!.live!, ended: true } } }));

// ---------- Messages that wait for their time ----------
export const sealLater = async (chatId: string, text: string) => {
  const room = rooms.get(chatId)!;
  const content: Content = { kind: "text", text: text.trim(), mid: crypto.randomUUID(), rev: 0, at: Date.now(), ...(room.ttl ? { ttl: room.ttl } : {}) };
  const sealed = await sealFor(room, content);
  // The words are kept here so that the list of waiting messages can show them; other devices of this account open them.
  return { sealed, clientId: content.mid };
};
export async function openLater(chatId: string, sealed: Sealed): Promise<string | null> {
  const room = rooms.get(chatId);
  if (!room) return null;
  await ready().catch(() => undefined);
  return ask<Json>("openOnce", roomName(room), me, sealed, "inchat.message").then((content) => typeof content.text === "string" ? content.text : null, () => null);
}

// ---------- Calls ----------
/** The setup of a call holds the keys of its sound and picture, so it goes sealed. Null: this chat is not encrypted. */
export async function sealSignal(chatId: string, callId: string, signal: object) {
  if (!await willSeal(chatId)) return null;
  return sealFor(rooms.get(chatId)!, { callId, to: chatId, at: Date.now(), id: crypto.randomUUID(), signal }, "inchat.call");
}
const heardSignals = new Set<string>();
export async function openSignal(chatId: string, callId: string, sealed: Sealed): Promise<object> {
  const room = rooms.get(chatId);
  if (!room) throw new SealedError("failed");
  await ready();
  const open = () => ask<{ callId: string; to: string; at: number; id: string; signal: object }>("openOnce", roomName(room), chatId, sealed, "inchat.call");
  // The key may be a moment behind the signal.
  const inside = await open().catch(async () => { await ask("sync"); return open(); });
  if (inside.callId !== callId || inside.to !== me || heardSignals.has(inside.id) || Math.abs(Date.now() - inside.at) > 10 * 60_000) throw new SealedError("failed");
  heardSignals.add(inside.id);
  return inside.signal;
}

// ---------- Leaving ----------
/** Deleted messages leave the device's own store too. */
export const forgetMessages = (ids: number[]) => {
  for (const id of ids) { known.delete(id); plain.delete(id); }
  return ask("forgetMessages", ids).catch(() => undefined);
};
export const forgetChat = (chatId: string) => {
  const room = rooms.get(chatId);
  if (!room) return Promise.resolve(undefined);
  for (const [id, one] of known) if (one.room.chatId === chatId) known.delete(id);
  for (const [id, one] of plain) if (one.room.chatId === chatId) plain.delete(id);
  return ask("forgetRoom", roomName(room)).catch(() => undefined);
};
/** Whether signing out here would lose messages for good: this device can open encrypted chats and there is no backup of the keys. */
export const wouldLose = () => status.state === "ready" && status.rooms.length > 0 && !status.canRecover;

// ---------- Reminders. The server does not know what is inside, so an open app reminds. ----------
const remindedName = () => `inchat-reminded-${me}`;
export function dueReminders(at = Date.now()): { id: number; chatId: string; title: string; minutes: number }[] {
  if (!me) return [];
  let done: number[] = [];
  try { done = JSON.parse(localStorage.getItem(remindedName()) ?? "[]") as number[]; } catch { /* Nothing was reminded yet. */ }
  const due = [...known.values()].filter((one) => one.content?.kind === "event" && !done.includes(one.raw.id)).flatMap((one) => {
    const { payload } = shown(one.room, one.raw);
    if (payload?.kind !== "event" || !payload.event.remindMinutes) return [];
    const { event } = payload;
    const starts = Date.parse(event.startsAt);
    const coming = one.by === me || event.myRsvp === "going" || event.myRsvp === "interested";
    return coming && at >= starts - event.remindMinutes! * 60_000 && at < starts ? [{ id: one.raw.id, chatId: one.room.chatId, title: event.title, minutes: Math.max(1, Math.round((starts - at) / 60_000)) }] : [];
  });
  if (due.length) localStorage.setItem(remindedName(), JSON.stringify([...done, ...due.map((one) => one.id)].slice(-200)));
  return due;
}

// ---------- Trust ----------
export type Code = { digits: string[]; qr: string; verified: boolean; changed: boolean };
export const codeOf = async (userId: string) => { await ready(); return ask<Code>("codeOf", userId); };
export const verify = async (userId: string) => { await ask("verify", userId); await checkPeople([userId]); };
export const acceptIdentity = async (userId: string) => { await ask("acceptIdentity", userId); await checkPeople([userId]); };
export const acceptMembers = async (chatId: string) => { const room = rooms.get(chatId)!; await ask("acceptMembers", roomName(room), room.others); };
/** Who came into the group since this device last wrote there. */
export const newMembers = async (chatId: string) => { const room = rooms.get(chatId); return room ? ask<string[]>("newMembers", roomName(room), room.others) : []; };
/** The people of the chat that is open: new keys of theirs are noticed as soon as they are heard of. */
let watched: string[] = [];
const recheck = () => watched.length ? checkPeople(watched) : undefined;
export const watchPeople = (userIds: string[]) => { watched = userIds; return checkPeople(userIds); };
/** Looks whether any of these people has other keys than before. */
export async function checkPeople(userIds: string[]) {
  if (status.state !== "ready") return;
  const changed = await ask<string[]>("changedPeople", userIds).catch(() => [] as string[]);
  const next = { ...changedPeople };
  for (const id of userIds) { if (changed.includes(id)) next[id] = true; else delete next[id]; }
  if (Object.keys(next).sort().join() !== Object.keys(changedPeople).sort().join()) { changedPeople = next; tell(); }
}
export const askApproval = () => ask<void>("askApproval");
export const acceptApproval = (id: string) => ask<void>("acceptApproval", id);
export const confirmApproval = (id: string) => ask<void>("confirmApproval", id);
export const refuseApproval = (id: string) => ask<void>("refuseApproval", id);
export const createRecovery = () => ask<string>("createRecovery");
export const useRecovery = (key: string) => ask<void>("useRecovery", key);
export const startOver = () => ask<void>("startOver");

type View = { me: string; status: Status; changed: Record<string, true> };
let view: View = { me, status, changed: changedPeople };
const snapshot = () => view.me === me && view.status === status && view.changed === changedPeople ? view : view = { me, status, changed: changedPeople };
export const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const now = snapshot;
export type { Status, ServerInfo };
