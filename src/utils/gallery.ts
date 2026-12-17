// Photos and videos that someone sent are saved to this device when they are opened, if Settings › Data and storage › Save to gallery says so for that kind of chat.
import { getPrefs } from "./prefs";
import type { MediaFile } from "../types";

export type GalleryKind = "private" | "group";
const savedKey = "inchat-gallery-saved";
const kept = 400;

function savedIds(): string[] {
  try { const ids = JSON.parse(localStorage.getItem(savedKey) ?? "[]"); return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []; } catch { return []; }
}

/** Saves the file once, when its kind of chat is switched on. Returns true when a download started. */
export function saveToGallery(file: MediaFile, kind: GalleryKind) {
  if (!getPrefs().saveToGallery?.[kind]) return false;
  const saved = savedIds();
  if (saved.includes(file.id)) return false;
  try { localStorage.setItem(savedKey, JSON.stringify([...saved, file.id].slice(-kept))); } catch { /* it may be saved again next time */ }
  const link = document.createElement("a");
  link.href = file.url;
  link.download = file.name;
  link.rel = "noreferrer";
  document.body.append(link);
  link.click();
  link.remove();
  return true;
}
