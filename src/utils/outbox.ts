// Messages on their way. They show in the chat at once, go out in order, and wait here while there is no internet.
// Words wait in localStorage and files in IndexedDB (pendingUploads), so a reload loses neither.
import { useSyncExternalStore } from "react";
import { api, ApiError, OfflineError } from "../services/api";
import { getPrefs, playSound } from "./prefs";
import { clockTime } from "./listTime";
import { keepMine } from "./speed";
import { dropUpload, forgetUploads, keepUpload, stillWaiting, uploadsOf } from "./pendingUploads";
import type { Chat, MediaFile, Message } from "../types";

type Quote = NonNullable<Message["replyTo"]>;
type Waiting = { id: number; clientId: string; chatId: string; text: string; createdAt: string; replyTo?: Quote; state: "sending" | "queued" | "failed" | "sent"; error?: string; files?: MediaFile[]; progress?: number; once?: boolean };
type Load = {
  account: string; files: File[]; /** The id of each file that has arrived, by its place. */ uploaded: (string | undefined)[];
  stop: AbortController; running: boolean; transcript?: string; again?: boolean;
  /** Brought back from the device after a reload: another tab may hold the same files and send them first. */ restored?: boolean;
};
const loads = new Map<string, Load>();

let account = "";
let items: Waiting[] = [];
let lastId = 0;
let running = false;
let retry = 0;
let afterSend: (clientId: string) => Promise<unknown> = async () => undefined;
const listeners = new Set<() => void>();
const storageKey = () => `inchat-outbox-${account}`;

function change(next: Waiting[]) {
  items = next;
  if (account) {
    const unsent = items.filter((item) => item.state !== "sent" && !item.files);
    if (unsent.length) localStorage.setItem(storageKey(), JSON.stringify(unsent));
    else localStorage.removeItem(storageKey());
  }
  listeners.forEach((listener) => listener());
}
const patch = (clientId: string, update: Partial<Waiting>) => change(items.map((item) => item.clientId === clientId ? { ...item, ...update } : item));
/** Keeps the files of a message on the device until it has gone. */
function remember(clientId: string) {
  const load = loads.get(clientId);
  const item = items.find((entry) => entry.clientId === clientId);
  if (!load || !item || load.account !== account || load.stop.signal.aborted) return;
  void keepUpload({ clientId, account: load.account, chatId: item.chatId, text: item.text, createdAt: item.createdAt, replyTo: item.replyTo, once: item.once, transcript: load.transcript, files: load.files, uploaded: load.uploaded, ...(item.state === "failed" ? { error: item.error } : {}) });
}
/** Nothing was refused: no connection, a busy server or one between versions. It stays in line and goes by itself. */
const later = (error: unknown) => error instanceof OfflineError || !navigator.onLine || error instanceof ApiError && [408, 429, 502, 503, 504].includes(error.status);
const shownFiles = (clientId: string, files: File[]): MediaFile[] => files.map((file, place) => ({ id: `${clientId}-${place}`, name: file.name, mimeType: file.type.split(";")[0] || "application/octet-stream", sizeBytes: file.size, url: URL.createObjectURL(file) }));

async function run() {
  if (running || !account) return;
  running = true;
  window.clearTimeout(retry);
  try {
    for (let next = waitingItem(); next; next = waitingItem()) {
      const { clientId, chatId, text, replyTo } = next;
      const owner = account;
      patch(clientId, { state: "sending" });
      try {
        await api.sendMessage(owner, chatId, text, "text", undefined, { clientId, ...(replyTo ? { replyToId: replyTo.id } : {}) });
        if (owner !== account) return;
        patch(clientId, { state: "sent" });
        // The saved message takes this one's place as soon as the chat is loaded again.
        void afterSend(clientId).catch(() => undefined).then(() => change(items.filter((item) => item.clientId !== clientId)));
      } catch (error) {
        if (owner !== account) return;
        if (later(error)) {
          patch(clientId, { state: "queued" });
          retry = window.setTimeout(() => void run(), 5000);
          return;
        }
        patch(clientId, { state: "failed", error: error instanceof Error ? error.message : "Could not send this message." });
      }
    }
  } finally {
    running = false;
  }
}
const waitingItem = () => items.find((item) => !item.files && (item.state === "queued" || item.state === "sending"));
const forget = (clientId: string) => {
  const files = items.find((item) => item.clientId === clientId)?.files ?? [];
  loads.delete(clientId);
  void dropUpload(clientId);
  change(items.filter((item) => item.clientId !== clientId));
  window.setTimeout(() => files.forEach((file) => URL.revokeObjectURL(file.url)), 8000);
};

async function runFiles(clientId: string) {
  const load = loads.get(clientId);
  if (!load || load.running) return;
  load.running = true;
  let resend = false;
  const go = async () => {
    if (load.restored && !(await stillWaiting(clientId))) return forget(clientId);
    resend = await uploadFiles(clientId, load) === "again";
  };
  // One tab at a time sends the same files.
  try { await (navigator.locks ? navigator.locks.request(`inchat-upload-${clientId}`, go) : go()); }
  finally { load.running = false; }
  // Only now, with this turn over, is a second one not turned away.
  if (resend) void runFiles(clientId);
}

async function uploadFiles(clientId: string, load: Load): Promise<"again" | void> {
  const item = items.find((entry) => entry.clientId === clientId);
  if (!item) return;
  const owner = account;
  let shown = item.progress ?? 0;
  patch(clientId, { state: "sending" });
  try {
    // Three photos go up side by side; a video is shrunk on the way, and one at a time is enough for any phone.
    const parts = load.files.map((_, place): number => load.uploaded[place] ? 1 : 0);
    let turn = 0;
    const worker = async () => {
      for (let place = turn++; place < load.files.length; place = turn++) {
        if (load.uploaded[place]) continue;
        const saved = await api.uploadMedia(owner, load.files[place], (fraction) => {
          parts[place] = fraction;
          const progress = parts.reduce((sum, part) => sum + part, 0) / parts.length;
          if (progress - shown < 0.03) return;
          shown = progress;
          patch(clientId, { progress });
        }, load.stop.signal, item.chatId);
        load.uploaded[place] = saved.id;
        // One file is sent at once; keeping it again would only write it to disk twice.
        if (load.files.length > 1) remember(clientId);
      }
    };
    const workers = await Promise.allSettled(Array.from({ length: load.files.some((file) => file.type.startsWith("video/")) ? 1 : Math.min(3, load.files.length) }, worker));
    const failed = workers.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    if (load.stop.signal.aborted) throw new Error("Cancelled");
    patch(clientId, { progress: 0.99 });
    const mediaIds = load.uploaded as string[];
    // The saved message shows the files that are here already instead of loading them back.
    if (!item.once) load.files.forEach((file, place) => { if (/^(image|video)\//.test(file.type)) keepMine(mediaIds[place], URL.createObjectURL(file)); });
    await api.sendMessage(owner, item.chatId, item.text, "media", { mediaIds, ...(load.transcript ? { transcript: load.transcript } : {}), ...(item.once ? { once: true as const } : {}) }, { clientId, ...(item.replyTo ? { replyToId: item.replyTo.id } : {}) });
    void dropUpload(clientId);
    if (owner !== account) return;
    patch(clientId, { state: "sent" });
    void afterSend(clientId).catch(() => undefined).then(() => forget(clientId));
  } catch (error) {
    if (load.stop.signal.aborted) {
      for (const id of load.uploaded) if (id) void api.deleteMedia(id, owner).catch(() => undefined);
      return;
    }
    if (owner !== account) return;
    // The chat became encrypted while these were going up: they go again, sealed. So does a file the server no longer
    // has, after a long wait.
    if (((error as { code?: string }).code === "file-again" || error instanceof ApiError && error.status === 404 && load.uploaded.some(Boolean)) && !load.again) {
      load.again = true;
      for (const id of load.uploaded) if (id) void api.deleteMedia(id, owner).catch(() => undefined);
      load.uploaded = [];
      patch(clientId, { state: "queued" });
      return "again";
    } else if (later(error)) {
      patch(clientId, { state: "queued" });
      // With what has arrived, so that a reload now does not send it up again.
      remember(clientId);
      window.setTimeout(() => void runFiles(clientId), 5000);
    } else {
      patch(clientId, { state: "failed", error: error instanceof Error ? error.message : "Could not send this." });
      remember(clientId);
    }
  }
}

/** Opens the outbox of the signed-in account, or closes it with "". */
export function openOutbox(userId: string, onSent: (clientId: string) => Promise<unknown>) {
  afterSend = onSent;
  if (account === userId) return;
  account = userId;
  let saved: Waiting[] = [];
  try { saved = userId ? JSON.parse(localStorage.getItem(storageKey()) ?? "[]") as Waiting[] : []; } catch { /* unreadable: start empty */ }
  lastId = Math.max(lastId, Date.now());
  items = saved.map((item) => ({ ...item, id: -(lastId += 1), state: item.state === "failed" ? "failed" : "queued" }));
  listeners.forEach((listener) => listener());
  void run();
  if (userId) void restoreFiles(userId);
}

/** Files that were still on their way when INChat was last open: they go on, or wait for "Try again". */
async function restoreFiles(userId: string) {
  const kept = await uploadsOf(userId);
  if (account !== userId) return;
  const back: Waiting[] = [];
  for (const upload of kept) {
    const { clientId, files } = upload;
    if (items.some((item) => item.clientId === clientId)) continue;
    if (!loads.has(clientId)) loads.set(clientId, { account: userId, files, uploaded: [...upload.uploaded], stop: new AbortController(), running: false, transcript: upload.transcript, restored: true });
    back.push({ id: -(lastId += 1), clientId, chatId: upload.chatId, text: upload.text, createdAt: upload.createdAt, replyTo: upload.replyTo, state: upload.error ? "failed" : "queued", error: upload.error, progress: 0, once: upload.once, files: shownFiles(clientId, files) });
  }
  if (!back.length) return;
  change([...items, ...back].sort((one, other) => one.createdAt.localeCompare(other.createdAt)));
  for (const item of back) if (item.state === "queued") void runFiles(item.clientId);
}

/** Signing out: nothing that was not sent stays on this device. */
export function wipeOutbox(userId: string) {
  localStorage.removeItem(`inchat-outbox-${userId}`);
  void dropFiles(userId);
  if (account !== userId) return;
  for (const load of loads.values()) load.stop.abort();
  loads.clear();
  change([]);
}

/** Signing out: files still waiting to go leave the device with the account. */
export async function dropFiles(userId: string) {
  for (const [clientId, load] of loads) if (load.account === userId) { load.stop.abort(); loads.delete(clientId); }
  await forgetUploads(userId);
}

/** When each message left this device, for the little flight into the chat. */
const leftAt = new Map<string, number>();
export const justSent = (clientId?: string | null) => Boolean(clientId) && Date.now() - (leftAt.get(clientId!) ?? 0) < 700;

/** `known`: the id of words typed in a notification, which the server may have already. */
export function sendText(chatId: string, text: string, replyTo?: Quote, known = "") {
  lastId = Math.max(lastId + 1, Date.now());
  if (!known) playSound("send");
  const clientId = known || (crypto.randomUUID?.() ?? `m-${lastId}-${Math.random().toString(36).slice(2)}`);
  leftAt.set(clientId, Date.now());
  change([...items, { id: -lastId, clientId, chatId, text, createdAt: new Date().toISOString(), replyTo, state: "queued" }]);
  void run();
}
/** Photos, videos, sounds and documents: they show at once and upload behind the scenes. */
export function sendFiles(chatId: string, files: File[], caption = "", replyTo?: Quote, transcript?: string, once = false) {
  lastId = Math.max(lastId + 1, Date.now());
  playSound("send");
  const clientId = crypto.randomUUID?.() ?? `f-${lastId}-${Math.random().toString(36).slice(2)}`;
  leftAt.set(clientId, Date.now());
  loads.set(clientId, { account, files, uploaded: [], stop: new AbortController(), running: false, transcript });
  change([...items, {
    id: -lastId, clientId, chatId, text: caption, createdAt: new Date().toISOString(), replyTo, state: "queued", progress: 0, ...(once ? { once } : {}),
    files: shownFiles(clientId, files),
  }]);
  remember(clientId);
  void runFiles(clientId);
}
export const retryMessage = (clientId: string) => { patch(clientId, { state: "queued", error: undefined }); if (loads.has(clientId)) { remember(clientId); void runFiles(clientId); } else void run(); };
export const discardMessage = (clientId: string) => {
  const load = loads.get(clientId);
  load?.stop.abort();
  // A failed upload is over already, so its files are cleared here.
  if (load && !load.running) for (const id of load.uploaded) if (id) void api.deleteMedia(id, account).catch(() => undefined);
  forget(clientId);
};

const goOn = () => {
  void run();
  for (const item of items) if (item.files && item.state === "queued") void runFiles(item.clientId);
};
window.addEventListener("online", goOn);
document.addEventListener("visibilitychange", () => { if (!document.hidden) goOn(); });

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useOutbox = () => useSyncExternalStore(subscribe, () => items);

/** The newest message of these that the server has (one still on its way has no id of the server's). */
export const shownUpTo = (messages: readonly { id: number }[]) => messages.reduce((top, message) => Math.max(top, message.id), 0) || undefined;

/** The chats with the messages still on their way added at the end. */
export function withOutbox(chats: Chat[], waiting: Waiting[]): Chat[] {
  if (!waiting.length) return chats;
  return chats.map((chat) => {
    const saved = new Set(chat.messages.map((message) => message.clientId).filter(Boolean));
    const extra = waiting.filter((item) => item.chatId === chat.id && !saved.has(item.clientId)).map((item): Message => ({
      id: item.id, author: "me", text: item.once ? "" : item.text, kind: item.files ? "media" : "text", ...(item.files ? { payload: { kind: "media" as const, ...(item.once ? { files: [], once: { opened: false } } : { files: item.files }) }, progress: item.state === "sending" ? item.progress : undefined } : {}), clientId: item.clientId, createdAt: item.createdAt,
      time: clockTime(Date.parse(item.createdAt), getPrefs().language),
      replyTo: item.replyTo ?? null, error: item.error,
      sending: item.state === "failed" ? "failed" : item.state === "sent" ? undefined : "queued",
    }));
    return extra.length ? { ...chat, messages: [...chat.messages, ...extra] } : chat;
  });
}
