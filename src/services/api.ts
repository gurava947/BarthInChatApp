import { groupsOn } from "../utils/groupsOn";
import type { DeleteAnimation } from "../utils/prefs";
import type { GroupRules } from "../utils/groupRights";
import type { AskOptions, Credential, MakeOptions } from "./passkey";
import type { ScheduledMessage, AccountExtras, ArchivedStory, Automation, DeviceList, BootstrapData, Chat, ChatTheme, ProfileFields, TwoFactorStatus, FeedComment, FeedPost, MediaFile, NotificationItem, ProfileInfo, Message, MessageKind, MessagePayloadInput, PrivacySettings, ProfileLook, FolderInvite, StorageInfo, StoragePlace, StorageUsage, StoryUpdate, User, UserNote, FeedPlace } from "../types";
import { t } from "../i18n";
import { keepAnswer, keptAnswer } from "./keptChats";
import { isSupabaseChatMode } from "./chatBackend";
import { compressVideo, worthCompressing } from "./compressVideo";
import { isTemporary, putParts, type PartLink, type PartsAgain } from "./multipart";
import { keepOlder, keepSame } from "../utils/keepSame";
import { withoutGone } from "../utils/gone";
import { withOlderPosts } from "../utils/olderPosts";
import type { HistoryKind } from "../utils/history";
import type { Presence } from "../utils/presence";
import { knowMedia } from "../utils/speed";
import { isOn, marksIn } from "../e2ee/marks";
import { knowsSealed, listName, loadSealing, sealingNow, type Sealing } from "./sealing";

const apiBase = "/api";
export const realtimeUrl = window.location.origin;
export { isSupabaseChatMode };

/** The server answered, and refused. `field` names the input that is wrong, when one is. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code = "", readonly field = "", readonly method = "") {
    super(message);
  }
}
/** The server could not be reached at all; the same request may work once the connection is back. */
export class OfflineError extends Error {}
/** Fired on window when the server wants the two-factor code before anything else. */
export const secondStepEvent = "inchat:second-step";

/** Fired on window when this device has been signed out from another one. */
export const signedOutEvent = "inchat:signed-out";
/** Fired on window when the admin has stopped this account. */
export const stoppedEvent = "inchat:stopped";

// A device let in by scanning its picture with a phone holds INChat's own key instead of a Supabase session.
const linkedName = "inchat-linked-key";
const deviceName = "inchat-device";
export const linkedKey = () => localStorage.getItem(linkedName) ?? "";
/** Forgets that anyone was signed in on this device. */
export function forgetSignIn() {
  setLinkedKey("");
  localStorage.removeItem(deviceName);
}
export function setLinkedKey(key: string) {
  if (key) localStorage.setItem(linkedName, key);
  else localStorage.removeItem(linkedName);
}

function refusal(status: number, body: { error?: string; code?: string; field?: string; method?: string }, fallback: string) {
  const error = new ApiError(body.error ?? fallback, status, body.code, body.field, body.method);
  if (error.code === "mfa_required") window.dispatchEvent(new CustomEvent(secondStepEvent, { detail: error.method }));
  if (error.code === "signed_out") window.dispatchEvent(new Event(signedOutEvent));
  if (error.code === "stopped") window.dispatchEvent(new Event(stoppedEvent));
  return error;
}

/** The last sign-in token used, so one request can go out at once while the page is closing. */
let lastAuthorization = "";

export async function authorizationHeaders(headers?: HeadersInit): Promise<Headers> {
  const result = new Headers(headers);
  const linked = linkedKey();
  if (linked) {
    result.set("Authorization", `Bearer ${linked}`);
    lastAuthorization = `Bearer ${linked}`;
    return result;
  }
  const { supabase } = await import("./supabase");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new OfflineError(t("You are offline. Check your connection and try again."));
  if (!data.session?.access_token) throw new Error(t("Your session has expired. Sign in again."));
  result.set("Authorization", `Bearer ${data.session.access_token}`);
  lastAuthorization = `Bearer ${data.session.access_token}`;
  return result;
}

/** How this server delivers live updates and takes uploads: locally, or as Vercel functions. */
export interface ServerInfo {
  live: "socket" | "broadcast";
  uploads: "server" | "direct";
  maxUploadBytes: number;
  /** GIF search is set up on the server. */
  gifs: boolean;
  /** Where files too big for the server itself go: an S3 bucket, or Vercel Blob. */
  directTo: "s3" | "blob";
  /** The bucket takes a big file in parts, several at a time, and the upload can carry on after a lost connection. */
  multipart: boolean;
  /** "device": the server cannot make lighter copies of videos, so the phone that sent one does. */
  copies?: "device";
}
/** Settings › Admin (server/admin.mjs). */
export type AdminCounts = { people: number; newPeople: number; activePeople: number; stopped: number; posts: number; reels: number; reports: number };
export type AdminPerson = { id: string; name: string; username: string; createdAt: string; posts: number; stopped: boolean };
export type AdminReport = {
  id: number; reason: string; details: string; createdAt: string; reporter: { id: string; name: string };
  target: { kind: "person" | "post" | "reel"; id: string; personId: string; name: string; stopped: boolean; gone: boolean; text: string; media: MediaFile | null };
};
/** One online GIF: a small moving picture to look at, a still of it, and the file to send. */
export type GifResult = { id: string; title: string; preview: string; still: string; file: string; width: number; height: number };
/** What an upload is doing now: shrinking a video on this device, or sending bytes. */
export type UploadPhase = "preparing" | "uploading";
export type UploadProgress = (fraction: number, phase?: UploadPhase) => void;
let serverInfoRequest: Promise<ServerInfo> | null = null;
export function serverInfo(): Promise<ServerInfo> {
  serverInfoRequest ??= fetch(`${apiBase}/health`)
    .then((response): Promise<Partial<ServerInfo> & { media?: string }> | Partial<ServerInfo> => response.ok ? response.json() : {})
    .then((info): ServerInfo => ({ live: info.live === "broadcast" ? "broadcast" : "socket", uploads: info.uploads === "direct" ? "direct" : "server", maxUploadBytes: typeof info.maxUploadBytes === "number" && info.maxUploadBytes > 0 ? info.maxUploadBytes : 25 * 1024 * 1024, gifs: info.gifs === true, directTo: "media" in info && info.media === "s3" ? "s3" : "blob", multipart: info.multipart === true, ...(info.copies === "device" ? { copies: "device" } : {}) }))
    .catch((error: unknown) => {
      serverInfoRequest = null;
      throw new OfflineError(t("You are offline. Check your connection and try again."));
    });
  return serverInfoRequest;
}

// Hosted (Vercel) requests are limited to about 4.5 MB, so bigger files go straight to storage.
const largeFileBytes = 4 * 1024 * 1024;
const fileExtensions: Record<string, string> = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
  "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
  "audio/webm": ".webm", "audio/mpeg": ".mp3", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/wav": ".wav",
  "application/pdf": ".pdf", "application/zip": ".zip", "text/plain": ".txt", "text/csv": ".csv",
  "application/msword": ".doc", "application/vnd.ms-excel": ".xls", "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
};
const extensionOf = (name: string) => /\.[a-z0-9]{1,5}$/.exec(name.toLowerCase())?.[0].replace(/^\.jpeg$/, ".jpg") ?? "";
/** Documents people can send, for the file picker. */
export const documentTypes = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";

/** Whether this kind of file may be sent at all; programs and other unknown kinds may not. */
export function canSend(file: File): boolean {
  try { readyFile(file); return true; } catch { return false; }
}

/** The same file under a type and name the server accepts. Devices disagree about both (for example, ZIP files on Windows). */
function readyFile(file: File): File {
  const extension = extensionOf(file.name);
  let type = file.type.split(";")[0].toLowerCase();
  if (!fileExtensions[type] || fileExtensions[type] !== extension) {
    const byName = Object.entries(fileExtensions).filter(([, value]) => value === extension).map(([key]) => key);
    // ".webm" can hold sound or video: keep what the device says.
    if (byName.length && !byName.includes(type)) type = byName.find((key) => key.split("/")[0] === type.split("/")[0]) ?? byName[0];
  }
  const wanted = fileExtensions[type];
  if (!wanted) throw new Error(t("\"{name}\" cannot be sent. Choose a photo, a video, a sound, a PDF, an Office file, a text file or a ZIP.", { name: file.name }));
  const base = file.name.slice(0, file.name.length - (extension ? file.name.length - file.name.lastIndexOf(".") : 0))
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+|[. ]+$/g, "").slice(0, 100) || "file";
  const name = `${base}${wanted}`;
  return name === file.name && type === file.type ? file : new File([file], name, { type, lastModified: file.lastModified });
}

/** One PUT of the whole file to an S3 bucket, with a link the server made for exactly this file, type and size. */
async function putToBucket(pathname: string, file: File, onProgress?: UploadProgress, signal?: AbortSignal) {
  const link = await request<{ url: string; headers: Record<string, string> }>("/media/upload-url", {
    method: "POST",
    body: JSON.stringify({ pathname, contentType: file.type, size: file.size }),
  });
  for (let attempt = 1; ; attempt += 1) {
    try {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new DOMException(t("Cancelled."), "AbortError"));
        // XMLHttpRequest, because fetch cannot report upload progress.
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", link.url);
        for (const [name, value] of Object.entries(link.headers)) xhr.setRequestHeader(name, value);
        xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress?.(Math.min(0.99, event.loaded / event.total)); };
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(Object.assign(new Error(t("The storage answered {status}.", { status: xhr.status })), { retry: xhr.status >= 500 }));
        xhr.onerror = () => reject(Object.assign(new Error(t("The connection dropped.")), { retry: true }));
        xhr.ontimeout = xhr.onerror;
        xhr.onabort = () => reject(new DOMException(t("Cancelled."), "AbortError"));
        signal?.addEventListener("abort", () => xhr.abort(), { once: true });
        xhr.send(file);
      });
      return;
    } catch (error) {
      // A dropped connection or a busy storage is tried again; a refusal is not.
      if (signal?.aborted || attempt >= 3 || !(error as { retry?: boolean }).retry) throw error;
    }
  }
}

/** Files above this go to a bucket in parts, several at a time, with a try for every part. Below it, one PUT does as well. */
const partedAbove = 6 * 1024 * 1024;

/** The parts path cannot be used now (the server answered 501, or something in it was refused): the whole file goes in one PUT, as it did before parts. */
class PartsUnavailable extends Error {}
let partsRefusedUntil = 0;
/** Not now, but later: no connection, a limit that lifts (429) or a server that is down for a moment (502, 503, 504). An upload in parts stays open and carries on at the next try. A plain 500 or a 501 is a refusal. */
const isBusy = (error: unknown) => error instanceof OfflineError || (error instanceof ApiError && [429, 502, 503, 504].includes(error.status));

/** What is known of the file's open upload to the bucket, so that a second try of the same file carries on where the first stopped. */
type OpenUpload = {
  pathname: string;
  uploadId: string;
  partBytes: number;
  finished: boolean;
  /** How many parts the bucket held when the last try began, and how many tries in a row ended with no more than that. */
  held: number;
  stuck: number;
};
const openUploads = new WeakMap<File, OpenUpload>();
/** Tries of one file in a row that bring no new part, before the parts path is left for one PUT. */
const stuckTries = 3;
/** The server could not join the parts, twice: the bucket does not take this join. */
class JoinRefused extends Error {}

/**
 * Sends `file` to the bucket in parts and joins them there. `key` is the file the person chose: a try that is cut short
 * (no connection) leaves the upload open under it, and the next try of the same file only sends what is missing.
 * Returns the pathname of the finished file.
 */
async function putInParts(userId: string, key: File, file: File, onProgress?: UploadProgress, signal?: AbortSignal): Promise<string> {
  const call = <T>(path: string, pathname: string, uploadId?: string) => request<T>(path, {
    method: "POST",
    body: JSON.stringify({ pathname, contentType: file.type, size: file.size, ...(uploadId ? { uploadId } : {}) }),
  });
  let open = openUploads.get(key);
  let done: number[] = [];
  let links: PartLink[] = [];
  if (open?.finished) return open.pathname;
  if (open) {
    try {
      ({ done, parts: links } = await call<PartsAgain>("/media/multipart/resume", open.pathname, open.uploadId));
    } catch (error) {
      // The bucket closed it (a day passed) or never had it: start again.
      if (!(error instanceof ApiError && error.status === 404)) {
        if (isBusy(error)) throw error;
        openUploads.delete(key);
        throw new PartsUnavailable();
      }
      openUploads.delete(key);
      open = undefined;
    }
  }
  if (open) {
    // A try that left the bucket with no more parts than the one before made no progress. A few in a row mean the parts path does not work for this file.
    open.stuck = done.length > open.held ? 0 : open.stuck + 1;
    open.held = done.length;
    if (open.stuck >= stuckTries) {
      openUploads.delete(key);
      void call("/media/multipart/abort", open.pathname, open.uploadId).catch(() => undefined);
      throw new PartsUnavailable();
    }
  }
  if (!open) {
    const pathname = `media/${userId}/${crypto.randomUUID()}${fileExtensions[file.type] ?? ".bin"}`;
    // 501 says this bucket key cannot run uploads in parts. Any other refusal ends the parts path too, and one PUT is tried.
    const started = await call<{ uploadId: string; partBytes: number; parts: PartLink[] }>("/media/multipart", pathname).catch((error: unknown) => {
      throw isBusy(error) ? error : new PartsUnavailable();
    });
    open = { pathname, uploadId: started.uploadId, partBytes: started.partBytes, finished: false, held: 0, stuck: 0 };
    links = started.parts;
    openUploads.set(key, open);
  }
  const { pathname, uploadId, partBytes } = open;
  const again = () => call<PartsAgain>("/media/multipart/resume", pathname, uploadId);
  /** The join. A 500 is the server saying the bucket refused it: once more after a moment, and then the parts path is left. */
  const join = async () => {
    try {
      await call("/media/multipart/complete", pathname, uploadId);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 500)) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      try {
        await call("/media/multipart/complete", pathname, uploadId);
      } catch (second) {
        throw second instanceof ApiError && second.status === 500 ? new JoinRefused() : second;
      }
    }
  };
  try {
    for (let round = 1; ; round += 1) {
      await putParts({ file, partBytes, links, done, again, onProgress: (fraction) => onProgress?.(fraction, "uploading"), signal });
      try {
        await join();
        break;
      } catch (error) {
        // A part that was reported as sent is not in the bucket (a lost answer): ask again which ones are, and send those.
        if (!(error instanceof ApiError && error.status === 409) || round >= 3) throw error;
        ({ done, parts: links } = await again());
      }
    }
  } catch (error) {
    if (signal?.aborted) {
      // Cancelled for good: the bucket may let go of the parts.
      openUploads.delete(key);
      void call("/media/multipart/abort", pathname, uploadId).catch(() => undefined);
      throw new DOMException(t("Cancelled."), "AbortError");
    }
    // Over for now: a lost connection or a busy server leaves the upload open for the next try of the same file.
    if (!(error instanceof JoinRefused)) {
      if (isBusy(error)) throw error;
      if (!(error instanceof ApiError) && isTemporary(error)) throw new OfflineError("The connection was lost. The upload goes on when it is back.");
    }
    // A refusal ends the upload (the bucket lets go of its parts). It may be the parts path that is refused (a signature, a policy, a limit),
    // so the file is sent in one PUT instead; if that is refused too, its own error is what the person sees.
    openUploads.delete(key);
    void call("/media/multipart/abort", pathname, uploadId).catch(() => undefined);
    console.warn("Upload in parts was refused, sending the file in one piece:", error);
    throw new PartsUnavailable();
  }
  open.finished = true;
  return pathname;
}

async function uploadToStorage(userId: string, key: File, file: File, info: ServerInfo, onProgress?: UploadProgress, signal?: AbortSignal, pixels?: Pixels | null): Promise<MediaFile> {
  const mimeType = file.type;
  let pathname = "";
  // An earlier try of this file ended after the parts were joined: only the last step is left.
  const afterJoin = openUploads.get(key)?.finished === true;
  if (info.directTo === "s3" && info.multipart && file.size > partedAbove && Date.now() > partsRefusedUntil) {
    try {
      pathname = await putInParts(userId, key, file, onProgress, signal);
    } catch (error) {
      if (!(error instanceof PartsUnavailable)) throw error;
      partsRefusedUntil = Date.now() + 5 * 60_000;
    }
  }
  if (!pathname) {
    pathname = `media/${userId}/${crypto.randomUUID()}${fileExtensions[mimeType] ?? ".bin"}`;
    try {
      if (info.directTo === "s3") await putToBucket(pathname, file, onProgress, signal);
      else {
        const { uploadPresigned } = await import("@vercel/blob/client");
        await uploadPresigned(pathname, file, {
          access: "private",
          contentType: mimeType,
          abortSignal: signal,
          handleUploadUrl: `${apiBase}/media/upload-url`,
          // Big files go up in parallel parts that retry on their own.
          multipart: file.size > 12 * 1024 * 1024,
          onUploadProgress: onProgress ? ({ percentage }) => onProgress(Math.min(0.99, percentage / 100), "uploading") : undefined,
          headers: Object.fromEntries(await authorizationHeaders()),
        });
      }
    } catch (error) {
      if (signal?.aborted) throw new DOMException(t("Cancelled."), "AbortError");
      throw new OfflineError(error instanceof Error && error.message ? `Upload failed: ${error.message}` : "The file could not be uploaded. Try again.");
    }
  }
  let result: { media: MediaFile };
  try {
    result = await request<{ media: MediaFile }>("/media/complete", {
      method: "POST",
      body: JSON.stringify({ pathname, name: file.name, mimeType, ...pixels }),
    });
  } catch (error) {
    // The file of an earlier try is gone from the bucket, or was saved already without the answer reaching this device: send it again.
    if (afterJoin && error instanceof ApiError && (error.status === 404 || error.status === 409)) {
      openUploads.delete(key);
      return uploadToStorage(userId, key, file, info, onProgress, signal, pixels);
    }
    throw error;
  }
  openUploads.delete(key);
  return absoluteMedia(result.media);
}

/** A video from a phone, shrunk once for each file the person chose, so that a second try of the same file does not do the work again. */
const shrunkVideos = new WeakMap<File, Promise<{ file: File; shrunk: boolean }>>();
/** The share of the ring that shrinking a video takes. Sending the rest takes about as long on a 4G phone line. */
const shrinkShare = 0.4;

/** Lighter copies of a video that has just arrived, made here when the server cannot (see lighterCopies.ts). */
function lighten(media: MediaFile, file: File, info: { copies?: string } | null) {
  if (info?.copies !== "device" || !file.type.startsWith("video/")) return;
  void import("./lighterCopies").then(({ makeLighterCopies }) => makeLighterCopies(media, file, async (mediaId, height, body) => {
    const headers = await authorizationHeaders();
    headers.set("Content-Type", body.type);
    const answer = await fetch(`${apiBase}/media/${encodeURIComponent(mediaId)}/copy?h=${height}`, { method: "PUT", headers, body });
    if (!answer.ok) throw new Error("The copy was not kept.");
  })).catch(() => undefined);
}

/** The encrypted side of a chat, when this one is encrypted or can become so now. Null: it is written to as before. */
async function sealingOf(userId: string, chatId: string, must = false): Promise<Sealing | null> {
  // Until this page has the server's chats, a chat that is ready for encryption looks like one that is not. It waits for them.
  const known = sealingNow();
  if (!(known?.knows(userId, chatId) && known.isSealedChat(chatId))) await chatsRead(userId);
  const sealing = must ? await openSealing(userId) : sealingNow();
  // The outbox may wake before the chats are read. A chat known to be encrypted waits for its keys; it never goes out plain.
  if (!sealing || !sealing.knows(userId, chatId)) {
    if (knowsSealed(userId) && isOn(marksIn((JSON.parse(localStorage.getItem(listName(userId)) ?? "{}") as Record<string, unknown>)[chatId]))) throw new OfflineError(t("You are offline. Check your connection and try again."));
    if (!sealing || !must) return null;
  }
  return await sealing.willSeal(chatId, must) ? sealing : null;
}
async function openSealing(userId: string) {
  const sealing = await loadSealing();
  sealing.setUpload((file) => uploadFile(userId, file, undefined, undefined, sealing));
  sealing.openSealing(userId, localStorage.getItem(deviceName) ?? "", request);
  return sealing;
}
/** Does something the plain way, and the encrypted way when the server says that this chat has become encrypted. */
async function plainOr<T>(userId: string, chatId: string, plain: () => Promise<T>, sealed: (sealing: Sealing) => Promise<T>): Promise<T> {
  const sealing = await sealingOf(userId, chatId);
  if (sealing) return sealed(sealing);
  try { return await plain(); } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "update_app") throw error;
    const late = await sealingOf(userId, chatId, true);
    if (!late) throw error;
    return sealed(late);
  }
}
/** What was deleted on the server leaves the encrypted store of this device as well. */
async function forgotten<T>(work: Promise<T>, forget: (sealing: Sealing) => Promise<unknown>): Promise<T> {
  const answer = await work;
  const sealing = sealingNow();
  if (sealing) void forget(sealing);
  return answer;
}
/** Whether this message can only be changed by this device's keys. */
const sealedMessage = (messageId: number) => { const sealing = sealingNow(); return sealing?.handles(messageId) ? sealing : null; };

/** Each answer of the server gets a number when it is asked for, so that an older one read late does not count over a newer one. */
let asks = 0;
/** Whether this page has read the account's chats from the server, for each account. */
const reads = new Map<string, { done: Promise<void>; resolve: () => void }>();
const readOf = (userId: string) => {
  let one = reads.get(userId);
  if (!one) { let resolve = () => undefined as void; const done = new Promise<void>((settle) => { resolve = settle; }); one = { done, resolve }; reads.set(userId, one); }
  return one;
};
/** Waits for the chats, but not for ever: without a connection the message waits in the outbox instead. */
async function chatsRead(userId: string) {
  const { done } = readOf(userId);
  let late = 0;
  const gone = await Promise.race([done.then(() => false), new Promise<boolean>((resolve) => { late = window.setTimeout(resolve, 12_000, true); })]);
  window.clearTimeout(late);
  if (gone) throw new OfflineError(t("You are offline. Check your connection and try again."));
}

/** The keys take a moment to open, so they start while the chats are still on their way. */
const early = <T,>(userId: string, answer: Promise<T>) => {
  if (!sealingNow() && knowsSealed(userId)) void openSealing(userId).catch(() => undefined);
  return answer;
};
/** Opens what is encrypted in an answer. Nothing extra is loaded for accounts without encrypted chats. */
/** `turn`: the number of a server answer (see asks), or 0 for the chats kept on this device; only a server answer counts as read. */
async function opened(userId: string, data: BootstrapPart, turn: number): Promise<BootstrapPart> {
  const read = () => { if (turn && data.chats) readOf(userId).resolve(); };
  if (!data.chats?.some((chat) => chat.sealed) && !knowsSealed(userId) && !sealingNow()) { read(); return data; }
  const sealing = await openSealing(userId);
  if (data.user?.name) sealing.setMyName(data.user.name);
  if (data.feed) sealing.learnPosts(data.feed);
  if (!data.chats) return data;
  const chats = await sealing.openChats(data.chats, data.directory, turn);
  read();
  return { ...data, chats, ...(data.locationShares ? { locationShares: [...data.locationShares, ...sealing.liveShares()] } : {}) };
}

/** The words of messages that wait for encrypted chats, read on this device. */
async function openScheduled({ items }: { items: ScheduledMessage[] }): Promise<{ items: ScheduledMessage[] }> {
  if (!items.some((item) => item.sealed)) return { items };
  return { items: await Promise.all(items.map(async (item) => item.sealed ? { ...item, text: await sealingNow()?.openLater(item.chatId, item.sealed) ?? "" } : item)) };
}

function absoluteMedia(media: MediaFile): MediaFile {
  const url = new URL(media.url, realtimeUrl).toString();
  knowMedia(url, media);
  return { ...media, url };
}

export function normalizeMessage(message: Message): Message {
  if (message.payload?.kind === "event" && message.payload.event.coverMedia) {
    return { ...message, payload: { ...message.payload, event: { ...message.payload.event, coverMedia: absoluteMedia(message.payload.event.coverMedia) } } };
  }
  if (message.payload?.kind === "media") {
    return { ...message, payload: { ...message.payload, files: message.payload.files.map(absoluteMedia) } };
  }
  if (message.payload?.kind === "feed" && message.payload.post?.media) {
    return {
      ...message,
      payload: { ...message.payload, post: { ...message.payload.post, media: absoluteMedia(message.payload.post.media) } },
    };
  }
  return message;
}

/** Which half of the account's data to read: the chats side, the social side, or both. */
export type BootstrapScope = "all" | "core" | "social";
/** What a partial read brings back: the account's own details and the keys of the half that was asked for. */
export type BootstrapPart = Partial<BootstrapData> & Pick<BootstrapData, "user">;
export const coreKeys = ["chats", "calls", "incomingRequests", "locationShares", "chatPreferences"] as const;
export const socialKeys = ["directory", "storage", "feed", "updates", "notes", "following"] as const;

/** The half of the data that a change announced by the live connection touches. Unknown changes read both. */
export function scopeOfEvent(type = ""): BootstrapScope {
  if (/^(message|message-updated|read|delivered|poll|event|chat-preferences|chat-flags|chat-cleared|call-deleted|location-share|location)$/.test(type)) return "core";
  if (/^(feed|feed:[a-z]+|updates|notes|follow|storage|user)$/.test(type)) return "social";
  return "all";
}

/** Chats from a refresh, with the older pages this person has already scrolled to still in front of them. */
function withOlderPages(shown: Chat[], fresh: Chat[]): Chat[] {
  const byId = new Map(shown.map((chat) => [chat.id, chat]));
  return fresh.map((chat) => {
    const before = byId.get(chat.id);
    // Messages that disappear by themselves are only ever taken from the server.
    if (!before || chat.disappearSeconds) return chat;
    const messages = keepOlder(before.messages, chat.messages, Boolean(chat.hasMoreMessages));
    return messages === chat.messages ? chat : { ...chat, messages, hasMoreMessages: before.hasMoreMessages };
  });
}

/** Puts a part on top of what is shown, keeping every object that did not change. Before anything is shown only a whole answer can start the page. */
export function mergeBootstrap(current: BootstrapData | null, part: BootstrapPart): BootstrapData | null {
  if (current) return keepSame(current, withoutGone({ ...current, ...part, ...(part.chats && { chats: withOlderPages(current.chats, part.chats) }), ...(part.feed && withOlderPosts(current, part.feed, part.feedNext ?? null)) }));
  return [...coreKeys, ...socialKeys].every((key) => part[key] !== undefined) ? part as BootstrapData : null;
}

const normalizePost = (post: FeedPost): FeedPost => ({ ...post, media: post.media ? absoluteMedia(post.media) : null, ...(post.gallery ? { gallery: post.gallery.map(absoluteMedia) } : {}) });

function normalizeBootstrap(data: BootstrapPart): BootstrapPart {
  const next = { ...data };
  if (data.chats) next.chats = data.chats.map((chat) => ({ ...chat, messages: chat.messages.map(normalizeMessage) }));
  if (data.feed) next.feed = data.feed.map(normalizePost);
  if (data.updates) next.updates = data.updates.map((update) => ({ ...update, media: update.media ? absoluteMedia(update.media) : null }));
  return next;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (isSupabaseChatMode) {
    throw new Error("This is not available here yet.");
  }
  const headers = await authorizationHeaders(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers,
      // Small deletes may run while the tab closes (pending chat delete); let them finish.
      keepalive: init?.method === "DELETE",
    });
  } catch {
    throw new OfflineError(t("You are offline. Check your connection and try again."));
  }

  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw refusal(response.status, result, "Something went wrong. Try again in a moment.");
  return result;
}

/** For the pages that come before signing in. */
async function ask<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new OfflineError(t("You are offline. Check your connection and try again.")); });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw refusal(response.status, result, "Something went wrong. Try again in a moment.");
  return result;
}

type Pixels = { width: number; height: number };

/** A photo's or video's width and height, so that the chat keeps its place while it loads; nothing where they cannot be read soon. */
async function pixelsOf(file: File): Promise<Pixels | null> {
  if (file.type.startsWith("image/")) {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
    if (!picture) return null;
    const size = { width: picture.width, height: picture.height };
    picture.close();
    return size;
  }
  if (!file.type.startsWith("video/")) return null;
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  video.preload = "metadata";
  const size = await new Promise<Pixels | null>((resolve) => {
    const timer = window.setTimeout(() => resolve(null), 4000);
    video.onloadedmetadata = () => { window.clearTimeout(timer); resolve(video.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : null); };
    video.onerror = () => { window.clearTimeout(timer); resolve(null); };
    video.src = url;
  });
  video.removeAttribute("src");
  video.load();
  URL.revokeObjectURL(url);
  return size;
}

/** Sends one file up: shrunk if it is a big video, sealed if it is for an encrypted chat. */
async function uploadFile(userId: string, original: File, onProgress?: UploadProgress, signal?: AbortSignal, sealing: Sealing | null = null): Promise<MediaFile> {
  const ready = readyFile(original);
  const info = await serverInfo().catch(() => null);
  const limit = info?.maxUploadBytes ?? 25 * 1024 * 1024;
  const tooBig = (size: number) => new Error(`"${ready.name}" is ${(size / 1048576).toFixed(1)} MB. Files can be up to ${Math.round(limit / 1048576)} MB.`);
  const shrinkable = worthCompressing(ready);
  // Say so before sending anything, instead of failing after a long upload. A video that can shrink is checked after it has.
  if (ready.size > limit && !shrinkable) throw tooBig(ready.size);
  if (ready.size === 0) throw new Error(`"${ready.name}" is empty.`);
  // The ring only climbs: shrinking a video fills its first share, sending fills the rest.
  let shown = 0;
  const show = (fraction: number, phase: UploadPhase) => { shown = Math.max(shown, fraction); onProgress?.(shown, phase); };
  let file = ready;
  let from = 0;
  if (shrinkable) {
    let job = shrunkVideos.get(original);
    if (!job) {
      job = compressVideo(ready, (fraction) => show(fraction * shrinkShare, "preparing"), signal).then((result) => ({ file: result, shrunk: result !== ready }));
      shrunkVideos.set(original, job);
      job.catch(() => shrunkVideos.delete(original));
    }
    const result = await job;
    file = result.file;
    if (result.shrunk) from = shrinkShare;
    if (file.size > limit) throw tooBig(file.size);
  }
  // Everything about the picture is done by now: what goes up from here on is unreadable to the server.
  const sealed = sealing && await sealing.sealFile(file);
  if (sealed) {
    file = sealed.file;
    if (file.size > limit) throw tooBig(file.size);
  }
  const arrived = async (media: MediaFile): Promise<MediaFile> => {
    if (!sealed || !sealing) { lighten(media, file, info); return media; }
    let small: { id: string; key: string; mimeType: string } | undefined;
    if (sealed.small) {
      const lighter = await uploadFile(userId, new File([sealed.small], "small.jpg", { type: "image/jpeg" }), undefined, signal, sealing.withoutLooks).catch(() => null);
      if (lighter?.sealed) small = { id: lighter.id, key: lighter.sealed.key, mimeType: "image/jpeg" };
    }
    return sealed.keep(media, small);
  };
  const send = onProgress ? (fraction: number, phase: UploadPhase = "uploading") => show(from + fraction * (1 - from), phase) : undefined;
  // The server does not learn the shape of a sealed picture: the message itself carries it.
  const pixels = sealed ? null : await pixelsOf(file);
  if (file.size > largeFileBytes && info?.uploads === "direct") {
    return arrived(await uploadToStorage(userId, original, file, info, send, signal, pixels));
  }
  const headers = await authorizationHeaders();
  headers.set("Content-Type", file.type);
  if (pixels) { headers.set("X-Media-Width", String(pixels.width)); headers.set("X-Media-Height", String(pixels.height)); }
  headers.set("X-User-Id", userId);
  headers.set("X-File-Name", encodeURIComponent(file.name));
  // XMLHttpRequest, because fetch cannot report upload progress.
  const result = await new Promise<{ status: number; body: { media?: MediaFile; error?: string; code?: string; method?: string } }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBase}/media`);
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    if (send) xhr.upload.onprogress = (event) => { if (event.lengthComputable) send(Math.min(0.99, event.loaded / event.total)); };
    xhr.onload = () => {
      let body: { media?: MediaFile; error?: string } = {};
      try { body = JSON.parse(xhr.responseText) as typeof body; } catch { /* not JSON */ }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new OfflineError("The file could not be uploaded. Check your connection and try again."));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => reject(new DOMException(t("Cancelled."), "AbortError"));
    if (signal?.aborted) return xhr.onabort(new ProgressEvent("abort"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
  if (result.status === 413) throw new Error(`"${file.name}" is too big to send.`);
  if (result.status < 200 || result.status >= 300) throw refusal(result.status, result.body, "The file could not be uploaded. Try again.");
  if (!result.body.media) throw new Error("The file could not be uploaded. Try again.");
  send?.(1);
  return arrived(absoluteMedia(result.body.media));
}

export const api = {
  logout: () => isSupabaseChatMode
    ? Promise.resolve({ signedOut: true })
    : request<{ signedOut: boolean }>("/logout", { method: "POST" }),
  login: async (name: string, email: string) => isSupabaseChatMode
    ? { user: await (await import("./supabaseChat")).loadSupabaseChatUser(name, email), device: undefined }
    : request<{ user: User; device?: string }>("/login", {
        method: "POST",
        // Signing in again on the same browser is not a new device.
        headers: { "X-Inchat-Device": localStorage.getItem(deviceName) ?? "" },
        body: JSON.stringify({ name, email }),
      }).then((result) => {
        if (result.device) localStorage.setItem(deviceName, result.device);
        return result;
      }),
  deleteAccount: (userId: string, confirmationEmail: string, proof?: string) => request<{ deleted: boolean }>("/account", {
    method: "DELETE",
    body: JSON.stringify({ userId, confirmationEmail, proof }),
  }),
  /** The account's data. With a scope, only that half: a chat message need not read the feed again. */
  /** `recent`: only the last messages of each chat; the older ones that are shown already stay (see mergeBootstrap). */
  bootstrap: async (userId: string, scope: BootstrapScope = "all", recent = 0): Promise<BootstrapPart> => {
    if (isSupabaseChatMode) return (await import("./supabaseChat")).loadSupabaseChatBootstrap(userId);
    const turn = ++asks;
    return opened(userId, normalizeBootstrap(await early(userId, request<BootstrapPart>(`/bootstrap?userId=${encodeURIComponent(userId)}${scope === "all" ? "" : `&scope=${scope}`}${recent ? `&recent=${recent}` : ""}`).then((answer) => {
      keepAnswer(userId, answer, scope === "all" && !recent, recent > 0);
      return answer;
    }))), turn);
  },
  /** The chats as this device last had them, to show while the server is asked. */
  keptBootstrap: async (userId: string): Promise<BootstrapPart | null> => {
    if (isSupabaseChatMode) return null;
    const kept = await keptAnswer(userId);
    // Kept from a time when there were groups: the server does not send them now, so they are not shown for a moment first.
    if (kept?.chats && !groupsOn) kept.chats = kept.chats.filter((chat) => chat.group?.kind !== "group");
    return kept && opened(userId, normalizeBootstrap(kept), 0);
  },
  loadOlderMessages: async (contactId: string, beforeMessageId: number) => {
    if (isSupabaseChatMode) return (await import("./supabaseChat")).loadOlderSupabaseMessages(contactId, beforeMessageId);
    const result = await request<{ messages: Message[]; hasMore: boolean }>(
      `/chats/${encodeURIComponent(contactId)}/messages?before=${beforeMessageId}`,
    );
    const messages = result.messages.map(normalizeMessage);
    return { ...result, messages: await sealingNow()?.openPage(contactId, messages) ?? messages };
  },
  /** `chatId`: the chat it is for. In an encrypted chat the file is sealed here first. */
  uploadMedia: async (userId: string, original: File, onProgress?: UploadProgress, signal?: AbortSignal, chatId = "") => {
    if (isSupabaseChatMode) throw new Error("Files cannot be sent here yet.");
    return uploadFile(userId, original, onProgress, signal, chatId ? await sealingOf(userId, chatId) : null);
  },
  sendMessage: async (senderId: string, recipientId: string, body: string, kind: MessageKind = "text", payload?: MessagePayloadInput, extra: { clientId?: string; replyToId?: number } = {}) =>
    isSupabaseChatMode
      ? kind === "text"
        ? (await import("./supabaseChat")).sendSupabaseTextMessage(senderId, recipientId, body)
        : Promise.reject(new Error("Only text messages can be sent here yet."))
      : plainOr(senderId, recipientId, () => request<{ id: number; createdAt: string }>("/messages", {
        method: "POST",
        body: JSON.stringify({ senderId, recipientId, body, kind, ...(payload ? { payload } : {}), ...extra }),
      }), (sealing) => sealing.send(recipientId, body, kind, payload, extra)),
  scheduled: async (userId: string) => openScheduled(await request<{ items: ScheduledMessage[] }>(`/scheduled?userId=${encodeURIComponent(userId)}`)),
  scheduleMessage: (userId: string, recipientId: string, body: string, sendAt: string) => plainOr(userId, recipientId, () => request<{ items: ScheduledMessage[] }>("/scheduled", {
    method: "POST",
    body: JSON.stringify({ userId, recipientId, body, sendAt }),
  }), async (sealing) => request<{ items: ScheduledMessage[] }>("/scheduled", {
    method: "POST",
    body: JSON.stringify({ userId, recipientId, sendAt, ...await sealing.sealLater(recipientId, body) }),
  })).then(openScheduled),
  moveScheduled: (userId: string, id: string, sendAt: string) => request<{ items: ScheduledMessage[] }>(`/scheduled/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, sendAt }),
  }).then(openScheduled),
  sendScheduled: (userId: string, id: string) => request<{ items: ScheduledMessage[] }>(`/scheduled/${encodeURIComponent(id)}/send`, {
    method: "POST",
    body: JSON.stringify({ userId }),
  }).then(openScheduled),
  deleteScheduled: (userId: string, id: string) => request<{ items: ScheduledMessage[] }>(`/scheduled/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }).then(openScheduled),
  /** Opens a view-once photo: this works one time. */
  /** The setup of a call, sealed for the other person when the chat is encrypted; null when it is not. */
  sealSignal: async (chatId: string, callId: string, signal: object) => {
    const sealing = sealingNow();
    return sealing ? sealing.sealSignal(chatId, callId, signal) : null;
  },
  /** The setup of a call as it was sealed. In an encrypted chat a plain one is refused: the server could have written it. */
  openSignal: async (chatId: string, callId: string, signal: { sealed?: { algorithm: string; ciphertext: string; session_id: string } }): Promise<object> => {
    const sealing = sealingNow();
    if (signal.sealed && sealing) return sealing.openSignal(chatId, callId, signal.sealed);
    if (signal.sealed || sealing?.isSealedChat(chatId)) throw new Error("This call could not be secured.");
    return signal;
  },
  openOnce: async (userId: string, messageId: number) => {
    const sealing = sealedMessage(messageId);
    if (sealing) return sealing.openOnce(messageId);
    const { url, caption } = await request<{ url: string; caption: string }>(`/messages/${messageId}/open`, { method: "POST", body: JSON.stringify({ userId }) });
    return { url: new URL(url, realtimeUrl).toString(), caption };
  },
  editMessage: (userId: string, messageId: number, body: string): Promise<unknown> => sealedMessage(messageId)?.change(messageId, () => ({ text: body.trim(), edited: true })) ?? request<{ edited: boolean }>(`/messages/${messageId}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, body }),
  }),
  reactToMessage: (userId: string, messageId: number, emoji: string | null): Promise<unknown> => sealedMessage(messageId)?.note(messageId, () => ({ emoji })) ?? request<{ emoji: string | null }>(`/messages/${messageId}/reaction`, {
    method: "PUT",
    body: JSON.stringify({ userId, emoji }),
  }),
  markAdult: (userId: string, messageId: number, adult: boolean): Promise<unknown> => sealedMessage(messageId)?.change(messageId, () => ({ adult })) ?? request<{ adult: boolean }>(`/messages/${messageId}/adult`, {
    method: "PUT",
    body: JSON.stringify({ userId, adult }),
  }),
  pinMessage: (userId: string, messageId: number, pinned: boolean): Promise<unknown> => sealedMessage(messageId)?.note(messageId, () => ({ pin: { on: pinned, at: Date.now() } })) ?? request<{ pinned: boolean }>(`/messages/${messageId}/pin`, {
    method: "PUT",
    body: JSON.stringify({ userId, pinned }),
  }),
  forwardMessage: async (userId: string, messageId: number, recipientId: string) => await sealingNow()?.forward(messageId, recipientId) ?? request<{ id: number }>(`/messages/${messageId}/forward`, {
    method: "POST",
    body: JSON.stringify({ userId, recipientId }),
  }),
  setChatFlags: (userId: string, contactId: string, flags: { muted?: boolean; muteSeconds?: number; pinned?: boolean; archived?: boolean }) => request<{ muted: boolean }>(`/chats/${encodeURIComponent(contactId)}/flags`, {
    method: "PUT",
    body: JSON.stringify({ userId, ...flags }),
  }),
  getSettings: (userId: string) => request<{ privacy: PrivacySettings; extras: AccountExtras; usage: StorageUsage }>(`/settings?userId=${encodeURIComponent(userId)}`),
  saveExtras: (userId: string, extras: Partial<AccountExtras>) => request<{ extras: AccountExtras }>("/settings", {
    method: "PUT",
    body: JSON.stringify({ userId, extras }),
  }),
  setDisappearing: (userId: string, contactId: string, seconds: number) => request<{ seconds: number }>(`/chats/${encodeURIComponent(contactId)}/disappearing`, {
    method: "PUT",
    body: JSON.stringify({ userId, seconds }),
  }),
  storyArchive: (userId: string) => request<{ stories: ArchivedStory[] }>(`/updates/archive?userId=${encodeURIComponent(userId)}`),
  deleteArchivedStory: (userId: string, id: string) => request<{ deleted: boolean }>(`/updates/archive/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  savePrivacy: (userId: string, privacy: Partial<Omit<PrivacySettings, "who">> & { who?: Partial<PrivacySettings["who"]> }) => request<{ privacy: PrivacySettings }>("/settings", {
    method: "PUT",
    body: JSON.stringify({ userId, privacy }),
  }),
  openSavedMessages: (userId: string) => request<{ id: string }>("/saved", { method: "POST", body: JSON.stringify({ userId }) }),
  createGroup: (userId: string, name: string, memberIds: string[]) => request<{ id: string }>("/groups", { method: "POST", body: JSON.stringify({ userId, name, memberIds }) }),
  setBlocked: (userId: string, contactId: string, blocked: boolean) => request<{ blocked: boolean }>(`/blocks/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify({ userId, blocked }) }),
  report: (userId: string, targetId: string, reason: string, details: string) => request<{ reported: boolean }>("/reports", { method: "POST", body: JSON.stringify({ userId, targetId, reason, details }) }),
  renameGroup: (userId: string, groupId: string, name: string) => request<{ name: string }>(`/groups/${encodeURIComponent(groupId)}`, { method: "PATCH", body: JSON.stringify({ userId, name }) }),
  addToGroup: (userId: string, groupId: string, memberIds: string[]) => request<{ added: string[] }>(`/groups/${encodeURIComponent(groupId)}/members`, { method: "POST", body: JSON.stringify({ userId, memberIds }) }),
  removeFromGroup: (userId: string, groupId: string, memberId: string) => request<{ removed: string }>(`/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  setAdmin: (userId: string, groupId: string, memberId: string, rights: string[]) => request<{ rights: string[] }>(`/groups/${encodeURIComponent(groupId)}/admins/${encodeURIComponent(memberId)}`, { method: "PUT", body: JSON.stringify({ userId, rights }) }),
  dropAdmin: (userId: string, groupId: string, memberId: string) => request<{ rights: null }>(`/groups/${encodeURIComponent(groupId)}/admins/${encodeURIComponent(memberId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  setGroupRules: (userId: string, groupId: string, rules: Partial<GroupRules>) => request<{ rules: GroupRules }>(`/groups/${encodeURIComponent(groupId)}/rules`, { method: "PUT", body: JSON.stringify({ userId, ...rules }) }),
  /** For the one account that runs INChat; everyone else is told there is nothing there. */
  admin: {
    overview: () => request<AdminCounts>("/admin/overview"),
    people: (words: string, skip: number) => request<{ people: AdminPerson[]; more: boolean }>(`/admin/people?q=${encodeURIComponent(words)}&skip=${skip}`),
    setStopped: (id: string, stopped: boolean) => request<{ stopped: boolean }>(`/admin/people/${encodeURIComponent(id)}/stopped`, { method: "PUT", body: JSON.stringify({ stopped }) }),
    /** Opens a chat with someone who was not asked first. */
    openChat: (personId: string) => request<{ chatId: string }>("/admin/chats", { method: "POST", body: JSON.stringify({ personId }) }),
    removePost: (id: string) => request<{ deleted: boolean }>(`/admin/posts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    reports: () => request<{ reports: AdminReport[] }>("/admin/reports"),
    setHandled: (id: number, handled: boolean) => request<{ handled: boolean }>(`/admin/reports/${id}`, { method: "PUT", body: JSON.stringify({ handled }) }),
  },
  presence: (userId: string) => request<{ people: Presence[] }>(`/presence?userId=${encodeURIComponent(userId)}`),
  /** Messages and calls. `everyone`: from both sides of a chat of two, and `effect` is the animation the other side sees. */
  clearChatHistory: (userId: string, contactId: string, everyone = false, effect?: DeleteAnimation) => forgotten(request<{ hidden: number }>(`/chats/${encodeURIComponent(contactId)}/history`, { method: "DELETE", body: JSON.stringify({ userId, everyone, effect }) }), (sealing) => sealing.forgetChat(contactId)),
  hideMessages: (userId: string, messageIds: number[]) => forgotten(request<{ hidden: number }>("/messages/hide", { method: "POST", body: JSON.stringify({ userId, messageIds }) }), (sealing) => sealing.forgetMessages(messageIds)),
  /** A relay for calls with a password that expires, when this server runs one (TURN_HOST and TURN_SECRET). */
  turn: () => request<{ iceServers: RTCIceServer[]; ttl: number }>("/turn"),
  accountOverview: (userId: string) => request<{ blocked: { id: string; name: string }[]; }>(`/account/overview?userId=${encodeURIComponent(userId)}`),
  devices: () => request<DeviceList>("/devices"),
  /** Signs one device out, or every other one. */
  /** The password was changed: every other sign-in ends. */
  endOtherSignIns: () => request<{ ended: number }>("/devices/password", { method: "POST" }),
  endDevice: (id: string) => request<DeviceList>(`/devices/${encodeURIComponent(id)}`, { method: "DELETE" }),
  changeDevice: (id: string, change: { confirmed?: true; calls?: boolean }) => request<DeviceList>(`/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(change) }),
  setUnusedDays: (days: number) => request<DeviceList>("/devices/unused", { method: "PUT", body: JSON.stringify({ days }) }),
  startLink: (proof: string) => ask<{ id: string; number: number }>("/link", { proof }),
  claimLink: (id: string, secret: string) => ask<{ token?: string; waiting?: boolean }>(`/link/${encodeURIComponent(id)}/claim`, { secret }),
  linkInfo: (id: string) => request<{ name: string; place: string; choices: number[] }>(`/link/${encodeURIComponent(id)}`),
  approveLink: (id: string, number: number) => request<{ approved: boolean }>(`/link/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify({ number }) }),
  createFeedPost: (userId: string, kind: "post" | "reel", mediaIds: string[], caption: string) => request<{ post: FeedPost }>("/feed", {
    method: "POST",
    body: JSON.stringify({ userId, kind, mediaIds, caption }),
  }),
  /** Older posts below a place, or one post by its id. */
  olderPosts: async (userId: string, ask: FeedPlace | { postId: string }, authorId = "") => {
    const result = await request<{ posts: FeedPost[]; next: FeedPlace | null }>(`/feed?${new URLSearchParams({ userId, ...ask, ...(authorId ? { authorId } : {}) })}`);
    return { ...result, posts: result.posts.map(normalizePost) };
  },
  /** One part of the History page. `next`: where its next page starts. */
  history: async (userId: string, list: HistoryKind, from = 0) => {
    const result = await request<{ posts: FeedPost[]; next: number | null }>(`/history?${new URLSearchParams({ userId, list, from: String(from) })}`);
    return { ...result, posts: result.posts.map(normalizePost) };
  },
  keepWatched: (userId: string, postIds: string[]) => request<{ saved: boolean }>("/history", { method: "POST", body: JSON.stringify({ userId, postIds }) }),
  clearHistory: (userId: string, postId = "") => request<{ cleared: boolean }>(`/history?${new URLSearchParams({ userId, ...(postId && { postId }) })}`, { method: "DELETE" }),
  updateFeedPost: (postId: string, userId: string, caption: string) => request<{ updated: boolean; caption: string }>(`/feed/${encodeURIComponent(postId)}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, caption }),
  }),
  feedAction: (postId: string, userId: string, action: "like" | "repost" | "save", active: boolean) => request<{ liked?: boolean; saved?: boolean; reposted?: boolean }>(
    `/feed/${encodeURIComponent(postId)}/${action}${active ? "" : `?userId=${encodeURIComponent(userId)}`}`,
    active ? { method: "POST", body: JSON.stringify({ userId }) } : { method: "DELETE" },
  ),
  addFeedComment: async (postId: string, userId: string, text: string, parentId: string | null = null) => {
    const result = await request<{ comment: FeedComment }>(`/feed/${postId}/comments`, {
      method: "POST",
      body: JSON.stringify({ userId, text, parentId }),
    });
    if (!result.comment) throw new Error("Your comment could not be saved. Try again.");
    return result.comment;
  },
  getFeedComments: (postId: string, userId: string) => request<{ comments: FeedComment[] }>(`/feed/${encodeURIComponent(postId)}/comments?userId=${encodeURIComponent(userId)}`),
  deleteFeedComment: (postId: string, commentId: string, userId: string) => request<{ deleted: boolean }>(`/feed/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  notifications: (userId: string) => request<{ items: NotificationItem[] }>(`/notifications?userId=${encodeURIComponent(userId)}`),
  profileInfo: (profileId: string, userId: string) => request<ProfileInfo>(`/profiles/${encodeURIComponent(profileId)}?userId=${encodeURIComponent(userId)}`),
  deleteMedia: (mediaId: string, userId: string) => request<{ deleted: boolean }>(`/media/${encodeURIComponent(mediaId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  deleteFeedPost: (postId: string, userId: string) => request<{ deleted: boolean }>(`/feed/${encodeURIComponent(postId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  createUpdate: (userId: string, mediaId: string | null, caption: string, audience: "all" | "close" = "all") => request<{ update: StoryUpdate }>("/updates", {
    method: "POST",
    body: JSON.stringify({ userId, mediaId, caption, audience }),
  }),
  viewUpdate: (updateId: string) => request<{ viewed: boolean }>(`/updates/${encodeURIComponent(updateId)}/view`, { method: "POST" }),
  deleteUpdate: (updateId: string, userId: string) => request<{ deleted: boolean }>(`/updates/${encodeURIComponent(updateId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  createNote: (userId: string, text: string) => request<{ note: UserNote }>("/notes", {
    method: "POST",
    body: JSON.stringify({ userId, text }),
  }),
  deleteNote: (noteId: string, userId: string) => request<{ deleted: boolean }>(`/notes/${encodeURIComponent(noteId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  /** `upTo`: the newest message that was shown; anything that arrived after it stays unread. */
  markChatRead: (userId: string, contactId: string, upTo?: number) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ markSupabaseChatRead }) => markSupabaseChatRead(userId, contactId))
    : request<{ contactId: string; lastReadMessageId: number; updatedAt: string }>(`/chats/${encodeURIComponent(contactId)}/read`, {
      method: "POST",
      body: JSON.stringify({ userId, upTo }),
    }),
  markAllRead: (userId: string) => request<{ markedRead: boolean }>("/messages/read-all", {
    method: "POST",
    body: JSON.stringify({ userId }),
  }),
  setChatTheme: (userId: string, contactId: string, theme: ChatTheme, everyone = false) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ saveSupabaseChatTheme }) => saveSupabaseChatTheme(userId, contactId, theme))
    : request<{ contactId: string; theme: ChatTheme; updatedAt: string }>(`/chats/${encodeURIComponent(contactId)}/preferences`, {
      method: "PUT",
      body: JSON.stringify({ userId, theme, ...(everyone ? { scope: "everyone" } : {}) }),
    }),
  deleteChat: (userId: string, contactId: string) => forgotten(request<{ deleted: boolean; deletedMessages: number; deletedCalls: number }>(`/chats/${encodeURIComponent(contactId)}`, {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }), (sealing) => sealing.forgetChat(contactId)),
  /** `everyone`: from the history of both people; otherwise from one's own only. */
  deleteCall: (callId: number, userId: string, everyone = false, effect: DeleteAnimation = "dust") => request<{ deleted: boolean }>(`/calls/${callId}?userId=${encodeURIComponent(userId)}${everyone ? `&everyone=1&effect=${effect}` : ""}`, {
    method: "DELETE",
  }),
  /** From every side: one's own, and in a chat of two the other person's as well. */
  deleteMessages: (messageIds: number[], userId: string, effect: DeleteAnimation) => forgotten(request<{ deleted: number[] }>("/messages/delete", { method: "POST", body: JSON.stringify({ userId, messageIds, everyone: true, effect }) }), (sealing) => sealing.forgetMessages(messageIds)),
  /** Which of these messages this person can no longer see: deleted while this device was away. */
  goneMessages: (messageIds: number[], userId: string) => request<{ gone: number[] }>("/messages/gone", { method: "POST", body: JSON.stringify({ userId, messageIds }) }),
  /** The stickers this person made, the newest first. */
  stickers: async (userId: string) => (await request<{ stickers: MediaFile[] }>(`/stickers?userId=${encodeURIComponent(userId)}`)).stickers.map(absoluteMedia),
  keepSticker: async (userId: string, mediaId: string) => (await request<{ stickers: MediaFile[] }>("/stickers", { method: "POST", body: JSON.stringify({ userId, mediaId }) })).stickers.map(absoluteMedia),
  dropSticker: async (userId: string, mediaId: string) => (await request<{ stickers: MediaFile[] }>(`/stickers/${encodeURIComponent(mediaId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" })).stickers.map(absoluteMedia),
  deleteMessage: (messageId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ deleteSupabaseMessage }) => deleteSupabaseMessage(messageId, userId))
    : forgotten(request<{ deleted: boolean }>(`/messages/${messageId}?userId=${encodeURIComponent(userId)}`, {
      method: "DELETE",
    }), (sealing) => sealing.forgetMessages([messageId])),
  clearCallHistory: (userId: string) => request<{ deletedCalls: number }>("/calls", {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
  votePoll: (userId: string, pollId: number, optionId: number, selected = true): Promise<unknown> => sealedMessage(pollId)?.vote(pollId, optionId, selected) ?? request<{ voted: boolean }>(`/polls/${pollId}/votes`, {
    method: "POST",
    body: JSON.stringify({ userId, optionId, selected }),
  }),
  rsvpEvent: (userId: string, eventId: number, response: "going" | "interested" | "not_going"): Promise<unknown> => sealedMessage(eventId)?.note(eventId, () => ({ rsvp: response })) ?? request<{ saved: boolean }>(`/events/${eventId}/rsvp`, {
    method: "POST",
    body: JSON.stringify({ userId, response }),
  }),
  startLiveLocation: async (userId: string, recipientId: string, latitude: number, longitude: number, accuracy: number | null, durationMinutes: 5 | 10 | 15) => {
    const sealing = await sealingOf(userId, recipientId);
    if (sealing) return sealing.startLive(recipientId, { latitude, longitude, accuracy }, durationMinutes);
    const result = await request<{ share: { id: string; expiresAt: string } }>("/location-shares", {
    method: "POST",
      body: JSON.stringify({ userId, recipientId, consent: true, coords: { latitude, longitude, accuracy }, durationMinutes }),
    });
    return { shareId: result.share.id, expiresAt: result.share.expiresAt };
  },
  updateLiveLocation: (userId: string, shareId: string, latitude: number, longitude: number, accuracy: number | null): Promise<unknown> => (sealingNow()?.isSealedShare(shareId) ? sealingNow()!.moveLive(shareId, { latitude, longitude, accuracy }) : null) ?? request<{ updated: boolean }>(`/location-shares/${encodeURIComponent(shareId)}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, latitude, longitude, accuracy }),
  }),
  stopLiveLocation: (userId: string, shareId: string): Promise<unknown> => (sealingNow()?.isSealedShare(shareId) ? sealingNow()!.endLive(shareId) : null) ?? request<{ stopped: boolean }>(`/location-shares/${encodeURIComponent(shareId)}`, {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
  sendConnectionRequest: (senderId: string, recipientId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ sendSupabaseConnectionRequest }) => sendSupabaseConnectionRequest(senderId, recipientId))
    : request<{ id: number; status: "pending" }>("/connection-requests", {
      method: "POST",
      body: JSON.stringify({ senderId, recipientId }),
    }),
  acceptConnectionRequest: (requestId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ acceptSupabaseConnectionRequest }) => acceptSupabaseConnectionRequest(requestId, userId))
    : request<{ connected: boolean }>(`/connection-requests/${requestId}/accept`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),
  declineConnectionRequest: (requestId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ declineSupabaseConnectionRequest }) => declineSupabaseConnectionRequest(requestId, userId))
    : request<{ declined: boolean }>(`/connection-requests/${requestId}/decline`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),
  followUser: (followerId: string, followeeId: string) => request<{ status: "accepted" | "pending"; requestId?: number }>("/follows", {
    method: "POST",
    body: JSON.stringify({ followerId, followeeId }),
  }),
  unfollowUser: (followerId: string, followeeId: string) => request<{ unfollowed: boolean }>("/follows", {
    method: "DELETE",
    body: JSON.stringify({ followerId, followeeId }),
  }),
  makeFolderLink: (folder: { name: string; icon?: string; color?: string; groupIds: string[] }) => request<{ code: string; groups: number }>("/folder-links", { method: "POST", body: JSON.stringify(folder) }),
  folderLink: (code: string) => request<FolderInvite>(`/folder-links/${encodeURIComponent(code)}`),
  joinFolderLink: (code: string, groupIds: string[]) => request<{ joined: string[]; groupIds: string[] }>(`/folder-links/${encodeURIComponent(code)}/join`, { method: "POST", body: JSON.stringify({ groupIds }) }),
  deleteFolderLink: (code: string) => request<{ deleted: boolean }>(`/folder-links/${encodeURIComponent(code)}`, { method: "DELETE" }),
  saveProfile: (userId: string, fields: { name?: string; username?: string; bio?: string; pronouns?: string; avatarMediaId?: string | null; nameColor?: string; coverColor?: string; replyIcon?: string; birthday?: string; phone?: string; channelTitle?: string; channelUrl?: string }) => request<{ profile: ProfileFields & ProfileLook }>("/profile", { method: "PUT", body: JSON.stringify({ userId, ...fields }) }),
  automation: () => request<Automation>("/automation"),
  saveAutomation: (fields: Partial<Pick<Automation, "enabled" | "message" | "mode" | "from" | "to" | "zone" | "startsAt" | "endsAt">>) => request<Automation>("/automation", { method: "PUT", body: JSON.stringify(fields) }),
  searchGifs: (query: string, offset = 0) => request<{ gifs: GifResult[]; next: number | null }>(`/gifs?q=${encodeURIComponent(query)}&offset=${offset}`),
  /** Whether a web address can open inside INChat's own page: the server reads what the site says about being framed. */
  checkLink: (url: string) => request<{ embeddable: boolean; url: string; reason?: string }>(`/link-check?url=${encodeURIComponent(url)}&origin=${encodeURIComponent(window.location.origin)}`),
  /** Where files came from (a chat, a story, a profile), for the storage list. Up to 500 media ids a call. */
  storagePlaces: (userId: string, ids: string[]) => request<{ places: Record<string, StoragePlace> }>("/storage/places", { method: "POST", body: JSON.stringify({ userId, ids }) }),
  /** `all` when these are every contact of the phone and not a few chosen ones. */
  fromContacts: (emails: string[], phones: string[], all = false) => request<{ ids: string[] }>("/people/from-contacts", { method: "POST", body: JSON.stringify({ emails, phones, all }) }),
  forgetContacts: () => request<{ ok: boolean }>("/people/from-contacts", { method: "DELETE" }),
  findByEmail: (email: string) => request<{ id: string | null }>(`/people/by-email?email=${encodeURIComponent(email)}`),
  getPrefs: (userId: string) => request<{ prefs: Record<string, unknown>; updatedAt: string | null }>(`/prefs?userId=${encodeURIComponent(userId)}`),
  savePrefs: (userId: string, prefs: Record<string, unknown>, source: string) => request<{ updatedAt: string }>("/prefs", { method: "PUT", body: JSON.stringify({ userId, prefs, source }) }),
  /** The same save for a page that is closing: no waiting for a sign-in check, and the browser finishes the request after the page is gone. */
  savePrefsNow: (userId: string, prefs: Record<string, unknown>, source: string) => {
    if (isSupabaseChatMode || !lastAuthorization) return false;
    void fetch(`${apiBase}/prefs`, { method: "PUT", keepalive: true, headers: { Authorization: lastAuthorization, "Content-Type": "application/json" }, body: JSON.stringify({ userId, prefs, source }) }).catch(() => undefined);
    return true;
  },
  pushKey: () => request<{ key: string }>("/push/key"),
  subscribePush: (userId: string, subscription: PushSubscriptionJSON, timeZone: string) => request<{ subscribed: boolean }>("/push/subscribe", { method: "POST", body: JSON.stringify({ userId, subscription, timeZone }) }),
  unsubscribePush: (userId: string, endpoint: string) => request<{ subscribed: boolean }>("/push/unsubscribe", { method: "POST", body: JSON.stringify({ userId, endpoint }) }),
  testPush: (userId: string) => request<{ sent: boolean }>("/push/test", { method: "POST", body: JSON.stringify({ userId }) }),
  twoFactor: () => request<TwoFactorStatus>("/two-factor"),
  setUpTwoFactor: (userId: string, proof = "") => request<{ secret: string; uri: string }>("/two-factor/setup", { method: "POST", body: JSON.stringify({ userId, proof: proof || undefined }) }),
  enableTwoFactor: (userId: string, code: string) => request<{ codes: string[] }>("/two-factor/enable", { method: "POST", body: JSON.stringify({ userId, code }) }),
  newBackupCodes: (userId: string, code: string) => request<{ codes: string[] }>("/two-factor/codes", { method: "POST", body: JSON.stringify({ userId, code }) }),
  disableTwoFactor: (userId: string, code: string) => request<{ disabled: boolean }>("/two-factor/disable", { method: "POST", body: JSON.stringify({ userId, code }) }),
  forgetTrustedDevice: (userId: string, id: string) => request<TwoFactorStatus>(`/two-factor/trusted/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ userId }) }),
  cancelRecovery: (userId: string) => request<TwoFactorStatus>("/two-factor/recovery", { method: "DELETE", body: JSON.stringify({ userId }) }),
  verifySecondStep: (code: string, trust: boolean) => request<{ verified: boolean; usedBackupCode: boolean; codesLeft: number }>("/two-factor/verify", { method: "POST", body: JSON.stringify({ code, trust }) }),
  /** The question for a kept fingerprint or face; null when this person has none. */
  askPasskey: () => request<{ publicKey: AskOptions | null }>("/two-factor/passkey/options", { method: "POST", body: JSON.stringify({}) }),
  verifyPasskey: (credential: Credential, trust: boolean) => request<{ verified: boolean; usedBackupCode: boolean; codesLeft: number }>("/two-factor/passkey/verify", { method: "POST", body: JSON.stringify({ credential, trust }) }),
  passkeyOptions: (userId: string, code: string) => request<{ publicKey: MakeOptions }>("/two-factor/passkeys/options", { method: "POST", body: JSON.stringify({ userId, code }) }),
  addPasskey: (userId: string, credential: Credential, name: string) => request<TwoFactorStatus>("/two-factor/passkeys", { method: "POST", body: JSON.stringify({ userId, credential, name }) }),
  removePasskey: (userId: string, id: string) => request<TwoFactorStatus>(`/two-factor/passkeys/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ userId }) }),
  startRecovery: () => request<{ done: boolean; readyAt?: string }>("/two-factor/recovery", { method: "POST", body: JSON.stringify({}) }),
  clearStorage: (userId: string) => request<{ cleared: boolean; hiddenMessages: number; hiddenCalls: number; storage: StorageInfo }>("/storage", {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
};
