// What this device keeps in its cache, by kind of file and by chat, and the clean-up of old files.
import { api } from "../services/api";
import { autoRemoveDefaults, getPrefs, type AutoRemove } from "./prefs";
import type { StoragePlace } from "../types";
import { mediaCacheName } from "./mediaCache";

export type FileType = StoragePlace["type"];
/** Where a file came from, as the server knows it. */
export type Place = StoragePlace;
export type Kept = { key: Request; id: string; bytes: number; saved: number; type: FileType; place: Place | null };

const day = 86_400_000;
const idOf = (url: string) => decodeURIComponent(new URL(url, location.origin).pathname.split("/").pop() ?? "");

/** The type a file has when the server cannot say: from what the browser was told when it fetched it. */
const typeOfAnswer = (answer: Response): FileType => {
  const type = answer.headers.get("content-type") ?? "";
  return type.startsWith("image/") ? "photo" : type.startsWith("audio/") ? "voice" : type.startsWith("video/") ? "video" : "file";
};

/** Every file in the media cache with its size and the day it was first kept. */
export async function keptFiles(): Promise<Kept[]> {
  if (!("caches" in window) || !(await caches.has(mediaCacheName))) return [];
  const cache = await caches.open(mediaCacheName);
  const files: Kept[] = [];
  for (const key of await cache.keys()) {
    const answer = await cache.match(key);
    if (!answer) continue;
    const told = Number(answer.headers.get("x-inchat-size") ?? answer.headers.get("content-length") ?? 0);
    const bytes = told > 0 ? told : (await answer.clone().blob()).size;
    const when = Date.parse(answer.headers.get("date") ?? "");
    files.push({ key, id: idOf(key.url), bytes, saved: Number.isFinite(when) ? when : Date.now(), type: typeOfAnswer(answer), place: null });
  }
  return files;
}

/** Asks the server where the files came from (a chat, a story, a profile) and puts the answer on them. */
export async function placeFiles(userId: string, files: Kept[]) {
  for (let at = 0; at < files.length; at += 400) {
    const part = files.slice(at, at + 400);
    const { places } = await api.storagePlaces(userId, part.map((file) => file.id)).catch(() => ({ places: {} as Record<string, Place> }));
    for (const file of part) {
      const place = places[file.id];
      if (!place) continue;
      file.place = place;
      file.type = place.type;
    }
  }
  return files;
}

/** The kinds the Storage usage chart tells apart. */
export const slices = [
  ["photos", "Photos", "#3a86c8"],
  ["stickers", "Stickers and emoji", "#e0793c"],
  ["profile", "Profile photos", "#d4588a"],
  ["voice", "Voice messages", "#2f9c86"],
  ["videos", "Videos", "#8b6ce0"],
  ["other", "Other files", "#8a93a3"],
  ["app", "App files", "#5a6b86"],
] as const;
export type SliceKey = typeof slices[number][0];

export const sliceOf = (file: Kept): SliceKey =>
  file.place?.kind === "profile" ? "profile" : file.type === "sticker" ? "stickers" : file.type === "photo" ? "photos" : file.type === "voice" ? "voice" : file.type === "video" ? "videos" : "other";

/** What the app itself keeps so that it opens without a connection. */
export async function appFilesBytes() {
  if (!("caches" in window)) return 0;
  let sum = 0;
  for (const name of await caches.keys()) {
    if (!name.startsWith("inchat-shell")) continue;
    const store = await caches.open(name);
    for (const request of await store.keys()) sum += (await (await store.match(request))?.clone().blob())?.size ?? 0;
  }
  return sum;
}

/** Empties the media cache and the app's own files, except the page itself, so that INChat still opens without a connection. */
export async function clearDeviceFiles() {
  await caches.delete(mediaCacheName);
  for (const name of await caches.keys()) {
    if (!name.startsWith("inchat-shell")) continue;
    const store = await caches.open(name);
    for (const request of await store.keys()) if (new URL(request.url).pathname !== "/") await store.delete(request);
  }
}

/** Removes some of the kept files. */
export async function forgetFiles(files: Kept[]) {
  if (!files.length || !("caches" in window)) return;
  const cache = await caches.open(mediaCacheName);
  for (const file of files) await cache.delete(file.key);
}

/** How many days a kind of place keeps its files; 0 keeps them for ever. */
const daysFor = (rules: AutoRemove, place: Place | null) => place?.kind === "private" ? rules.private : place?.kind === "group" ? rules.group : place?.kind === "story" ? rules.story : 0;

/** Removes the files that stayed longer than their kind of place allows (Storage usage › Remove from the cache). Returns how many went. */
export async function sweepOldFiles(userId: string, now = Date.now()) {
  const rules = { ...autoRemoveDefaults, ...getPrefs().autoRemove };
  const windows = [rules.private, rules.group, rules.story].filter((days) => days > 0);
  if (!userId || !windows.length) return 0;
  const shortest = Math.min(...windows) * day;
  const old = (await keptFiles()).filter((file) => now - file.saved > shortest);
  if (!old.length) return 0;
  await placeFiles(userId, old);
  const gone = old.filter((file) => { const days = daysFor(rules, file.place); return days > 0 && now - file.saved > days * day; });
  await forgetFiles(gone);
  return gone.length;
}
