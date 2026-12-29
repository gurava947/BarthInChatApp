// Appearance, chat, notification and media preferences. Kept on the device for an instant start, and
// saved to the account so every device of one person behaves the same.
import { useSyncExternalStore } from "react";
import { api, isSupabaseChatMode } from "../services/api";
import { currentThemeId, dressApp, type ThemeId } from "../theme/themes";
import { paintIcons } from "../theme/icons";
import { batteryLow } from "./battery";
import { callDataOf, type CallData } from "./callData";
import type { FolderKind, folderIcons } from "./folders";
import { isSlow } from "./frames";
import { setLiquid } from "./liquid";
import { prefsKey as storageKey, unsavedKey } from "./keptPrefs";
import type { ChatWallpaperTheme } from "../types";

export const nameColors = ["#e0793c", "#d4588a", "#8b6ce0", "#3a86c8", "#2f9c86", "#4c9a52"];
export const quickReactions = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉"];
/** Tile colours behind the logo on the browser tab. */
export const appIcons = [
  { id: "default", label: "White", tile: "#ffffff" },
  { id: "vintage", label: "Saffron", tile: "#ffe3bf" },
  { id: "aqua", label: "Sky", tile: "#d6e9ff" },
  { id: "night", label: "Night", tile: "#0f1b33" },
] as const;
/** Days that photos, voice messages and files stay in this device's cache, by kind of place; 0 keeps them for ever (Settings › Storage usage). */
export type AutoRemove = { private: number; group: number; story: number };
export const autoRemoveDefaults: AutoRemove = { private: 0, group: 30, story: 2 };
/** The largest size, in megabytes, of a photo, video or file that loads by itself on each kind of network: 0 never, -1 no limit (Settings › Auto-download media). */
export type AutoDownload = Record<"mobile" | "wifi" | "roaming", Record<"photos" | "videos" | "files", number>>;
export const autoDownloadDefaults: AutoDownload = {
  mobile: { photos: 5, videos: 5, files: 1 },
  wifi: { photos: -1, videos: -1, files: 20 },
  roaming: { photos: 1, videos: 0, files: 0 },
};
export const swipeActions = ["archive", "pin", "mute", "delete", "read", "folder", "off"] as const;
export type SwipeAction = typeof swipeActions[number];
export type ChatFolder = { id: string; name: string; /** One emoji shown before the name, on the tab and on the tag. */ emoji?: string; chatIds: string[]; kinds?: FolderKind[]; without?: string[]; icon?: typeof folderIcons[number]; color?: string; /** Code of its invite link, when shared. */ link?: string };

export type NotificationKind = "likes" | "comments" | "reposts" | "follows" | "requests" | "messages";
export type NotificationPrefs = {
  paused: boolean;
  /** When the pause ends by itself; "" for only by hand. */
  pausedUntil?: string;
  messagesOnly: boolean;
  followedOnly: boolean;
  off: NotificationKind[];
  /** Quiet hours: local times "HH:MM" and the weekdays (0 = Sunday) they start on. */
  sleep: { on: boolean; start: string; end: string; days: number[] };
};

export type Prefs = {
  notifications: NotificationPrefs;
  themeMode: "light" | "dark" | "system" | "schedule" | "";
  colorTheme: ThemeId;
  textSize: number;
  bubbleRadius: number;
  wallpaper: ChatWallpaperTheme;
  wallpaperBlur: boolean;
  wallpaperMotion: boolean;
  /** Colours of one's own themes, newest first; a base look other than Day follows the colour after a dash ("#1a2b3c-dim"). */
  ownThemes: string[];
  nameColor: string;
  appIcon: typeof appIcons[number]["id"];
  chatListLines: 2 | 3;
  swipeAction: SwipeAction;
  animations: boolean;
  /** Stronger text, lines and buttons in every theme. */
  highContrast: boolean;
  powerSaving: boolean;
  /** Power saving one by one: what stays still, and the battery level (percent) that stops everything; 0 for never. */
  stillParts: MovingPart[];
  saveBelow: number;
  /** Little sounds for sending and deleting, and short buzzes on phones. */
  appSounds: boolean;
  vibration: boolean;
  sendWithEnter: boolean;
  tapNextMedia: boolean;
  pauseWhileRecording: boolean;
  pauseOthersWhilePlaying: boolean;
  microphoneId: string;
  distanceUnit: "auto" | "metric" | "imperial";
  messagePreview: boolean;
  messageSound: boolean;
  callSound: boolean;
  badgeCount: boolean;
  autoLoadMedia: boolean;
  autoLoadVideos: boolean;
  folders: ChatFolder[];
  recentChats: string[];
  recentEmojis: string[];
  /** What a double tap on a message answers with; "" for nothing. */
  quickReaction: string;
  /** The order pinned chats were dragged into. */
  pinnedOrder: string[];
  /** Deleting: ask first, what "Delete" does by default, and how long Undo stays on screen. */
  deleteConfirm: boolean;
  deleteDefault: "ask" | "me" | "everyone";
  deleteUndoSeconds: 0 | 5 | 10;
  deleteAnimation: DeleteAnimation;
  reelsAutoScroll: boolean;
  reelsAutoplay: boolean;
  loopReels: boolean;
  /** Online dots and "last seen" in the chats. */
  showPresence: boolean;
  /** Photos go out in full quality. */
  hdPhotos: boolean;
  /** My QR code: its colour (a place in the list) and up to six emoji that fly behind it. */
  qrColor: number;
  qrEmojis: string[];
  wallpaperDim: number;
  /** How bars, menus and dialogs are made: solid, frosted glass, or glass that also bends what is behind it. */
  surface: "normal" | "glass" | "liquid";
  /** The blur behind the glass in pixels, and how much shows through it (0 to 1). */
  glassBlur: number;
  glassClear: number;
  glassOn: GlassPart[];
  /** The bottom bar hangs free as a pill. */
  floatBar: boolean;
  iconStyle: "outline" | "bold" | "filled";
  /** Calls send and ask for less video and sound: never, on mobile data or slow networks, or always (callData.ts). */
  callData: CallData;
  /** A message of one to three emoji is shown large. */
  bigEmoji: boolean;
  /** Megabytes of photos and voice messages kept on this device; 0 keeps none. Kept per device. */
  mediaCacheMB: number;
  /** When kept files leave the cache, by kind of place. Kept per device. */
  autoRemove: AutoRemove;
  /** The person says this device is roaming, so its data is counted under Roaming. Kept per device. */
  roaming: boolean;
  /** What loads by itself in a chat, by kind of network. Kept per device. */
  autoDownload: AutoDownload;
  /** Photos and videos received in this kind of chat are saved to the device when they are opened. Kept per device. */
  saveToGallery: { private: boolean; group: boolean };
  /** Seconds that messages last in the chats this person starts: 0 off, or 86400, 604800, 7776000. Follows the account. */
  autoDeleteDefault: number;
  /** Voice messages are written down while recorded, where the browser can. */
  voiceText: boolean;
  /** Links in messages open in a window inside INChat when the site allows it. */
  openLinksInApp: boolean;
  /** Each chat in the list wears a small label for the folders it is in. */
  folderTags: boolean;
  /** Photos and videos their sender marked 18+ show without the blur. */
  showAdult: boolean;
  /** The language of INChat's own words. */
  language: "en" | "te";
  /** Setup tips on one's own profile that were closed with their cross (see setupTips). */
  hiddenTips: SetupTip[];
  /** The skin tone chosen for an emoji (by long press in the emoji panel): the plain emoji, and the tone mark that goes with it. */
  emojiTones: Record<string, string>;
};
/** The cards under "Complete your profile". */
export const setupTips = ["bio", "find", "photo", "post"] as const;
export type SetupTip = typeof setupTips[number];
export const glassParts = ["bars", "menus", "box"] as const;
export type GlassPart = typeof glassParts[number];
export const movingParts = ["interface", "messages", "stickers", "walls", "glass", "gifs", "videos", "calls", "dust", "particles", "fades", "liquid", "spoiler"] as const;
export type MovingPart = typeof movingParts[number];
export type DeleteAnimation = "dust" | "slide" | "shatter" | "crumple" | "pop" | "none";

const defaults: Prefs = {
  notifications: { paused: false, messagesOnly: false, followedOnly: false, off: [], sleep: { on: false, start: "22:00", end: "07:00", days: [0, 1, 2, 3, 4, 5, 6] } },
  themeMode: "",
  colorTheme: "normal",
  textSize: 14,
  bubbleRadius: 17,
  wallpaper: "pattern-doodle",
  wallpaperBlur: false,
  wallpaperMotion: false,
  ownThemes: [],
  nameColor: nameColors[0],
  appIcon: "default",
  chatListLines: 2,
  swipeAction: "archive",
  animations: true,
  highContrast: false,
  powerSaving: false,
  stillParts: [],
  saveBelow: 15,
  appSounds: true,
  vibration: true,
  sendWithEnter: true,
  tapNextMedia: true,
  pauseWhileRecording: true,
  pauseOthersWhilePlaying: true,
  microphoneId: "",
  distanceUnit: "auto",
  messagePreview: true,
  messageSound: true,
  callSound: true,
  badgeCount: true,
  autoLoadMedia: true,
  autoLoadVideos: true,
  folders: [],
  recentChats: [],
  recentEmojis: [],
  quickReaction: "❤️",
  pinnedOrder: [],
  deleteConfirm: true,
  deleteDefault: "ask",
  deleteUndoSeconds: 5,
  deleteAnimation: "dust",
  reelsAutoScroll: false,
  reelsAutoplay: true,
  loopReels: true,
  showPresence: true,
  hdPhotos: false,
  qrColor: 0,
  qrEmojis: ["❤️"],
  wallpaperDim: 0,
  surface: "normal",
  glassBlur: 20,
  glassClear: 0.45,
  glassOn: [...glassParts],
  floatBar: false,
  iconStyle: "outline",
  callData: "never",
  bigEmoji: true,
  language: "en",
  voiceText: true,
  openLinksInApp: false,
  folderTags: false,
  showAdult: false,
  mediaCacheMB: 500,
  autoRemove: { ...autoRemoveDefaults },
  roaming: false,
  autoDownload: JSON.parse(JSON.stringify(autoDownloadDefaults)) as AutoDownload,
  saveToGallery: { private: false, group: false },
  autoDeleteDefault: 0,
  hiddenTips: [],
  emojiTones: {},
};

/** What "Reset chat settings" puts back: the theme, text size, corners, name colour and wallpaper. */
export const chatLookDefaults = (): Partial<Prefs> => ({
  colorTheme: defaults.colorTheme, textSize: defaults.textSize, bubbleRadius: defaults.bubbleRadius, nameColor: defaults.nameColor,
  wallpaper: defaults.wallpaper, wallpaperBlur: defaults.wallpaperBlur, wallpaperMotion: defaults.wallpaperMotion, wallpaperDim: defaults.wallpaperDim,
});
const ownerKey = "inchat-prefs-owner";
const listeners = new Set<() => void>();

/** Anything saved by an earlier version, or by another device, in today's shape. */
function tidy(saved: Record<string, unknown>): Partial<Prefs> {
  const next = { ...saved } as Partial<Prefs> & { reduceMotion?: boolean };
  if (typeof next.colorTheme === "string") next.colorTheme = currentThemeId(next.colorTheme);
  const wallpaper = String(saved.wallpaper ?? "");
  if (wallpaper === "plain") next.wallpaper = "none";
  else if (["doodle", "dots", "waves"].includes(wallpaper)) next.wallpaper = `pattern-${wallpaper}`;
  // One flying emoji of earlier versions is the first of up to six now.
  const single = (saved as { qrEmoji?: unknown }).qrEmoji;
  if (typeof single === "string" && !Array.isArray(next.qrEmojis)) next.qrEmojis = single ? [single] : [];
  delete (next as { qrEmoji?: unknown }).qrEmoji;
  // 1.22.0, which was taken back, called "archive" "store". An action this version does not know would stop the chat list from opening.
  if (next.swipeAction !== undefined && !swipeActions.includes(next.swipeAction)) next.swipeAction = "archive";
  if (next.callData !== undefined) next.callData = callDataOf(next.callData);
  if (next.reduceMotion) next.animations = false;
  delete next.reduceMotion;
  return next;
}

function load(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Record<string, unknown>;
    return { ...defaults, ...tidy(saved) };
  } catch {
    return defaults;
  }
}

let current = load();

/** Power saving, switched on by hand or because the battery is low. */
export const isSaving = () => current.powerSaving || batteryLow(current.saveBelow);
export const animationsEnabled = () => current.animations && !isSaving()
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Whether one kind of thing may move. */
export const mayMove = (part: MovingPart) => animationsEnabled() && !current.stillParts.includes(part);

/** A theme being tried on in Settings; nothing is saved until Apply. */
let tryingOn: ThemeId | null = null;
export const themeOnTrial = () => tryingOn;
export function tryTheme(id: ThemeId | null) {
  if (tryingOn === id) return;
  tryingOn = id;
  applyPrefs();
  listeners.forEach((listener) => listener());
}

const wantsContrast = window.matchMedia("(prefers-contrast: more)");
/** Chosen in Settings, or asked for by the phone. */
export const strongContrast = () => current.highContrast || wantsContrast.matches;
wantsContrast.addEventListener?.("change", () => applyPrefs());

const root = document.documentElement;
let calling = false;
/**
 * During a call everything is solid and the wallpaper stands still, on every phone. The camera and the other person's picture
 * need that time, and behind a moving picture a blur is worked out again for every frame: on one phone a call drew about 60
 * frames a second with it, and 85 without.
 */
export function setCalling(on: boolean) {
  if (calling === on) return;
  calling = on;
  root.classList.toggle("in-call", on);
  applyPrefs();
}
export function applyPrefs() {
  dressApp(tryingOn ?? current.colorTheme, strongContrast());
  root.classList.toggle("more-contrast", strongContrast());
  const saving = isSaving();
  root.classList.toggle("no-animations", !current.animations || saving);
  for (const part of movingParts) root.classList.toggle(`still-${part}`, saving || current.stillParts.includes(part));
  // A phone that cannot keep up gets a thinner glass that does not bend.
  const surface = saving || calling || strongContrast() || current.stillParts.includes("glass") ? "normal" : (isSlow() || current.stillParts.includes("liquid")) && current.surface === "liquid" ? "glass" : current.surface;
  root.style.setProperty("--wallpaper-dim", String(Math.min(0.8, Math.max(0, current.wallpaperDim))));
  root.dataset.wallpaper = current.wallpaper;
  root.dataset.surface = surface;
  root.dataset.glass = surface === "normal" ? "" : current.glassOn.join(" ");
  root.style.setProperty("--glass-blur", `${Math.min(isSlow() ? 8 : 40, Math.max(0, current.glassBlur))}px`);
  root.style.setProperty("--glass-solid", `${Math.round((1 - Math.min(0.9, Math.max(0, current.glassClear))) * 100)}%`);
  root.classList.toggle("float-bar", current.floatBar);
  root.dataset.icons = current.iconStyle;
  setLiquid(surface === "liquid");
  root.style.setProperty("--message-size", `${current.textSize}px`);
  root.style.setProperty("--bubble-radius", `${current.bubbleRadius}px`);
  // A name of two colours ("#e0793c,#d4588a") has the second in --name-color-2.
  const [nameA = nameColors[0], nameB = nameA] = current.nameColor.split(",");
  root.style.setProperty("--name-color", nameA);
  root.style.setProperty("--name-color-2", nameB);
  paintIcons((appIcons.find((option) => option.id === current.appIcon) ?? appIcons[0]).tile);
}

export const getPrefs = () => current;
/** Draws what reads the settings once more, when something they lead to has arrived (the words of a language). */
export function showAgain() { current = { ...current }; listeners.forEach((listener) => listener()); }

/** True while the quiet hours from Notifications › Sleep mode are running. */
export function isSleeping(now = new Date(), sleep = current.notifications.sleep) {
  if (!sleep.on || sleep.start === sleep.end) return false;
  const minutes = (time: string) => { const [hours, mins] = time.split(":").map(Number); return hours * 60 + mins; };
  const time = now.getHours() * 60 + now.getMinutes();
  const start = minutes(sleep.start);
  const end = minutes(sleep.end);
  const today = now.getDay();
  if (start < end) return time >= start && time < end && sleep.days.includes(today);
  // The quiet hours pass midnight: the early part belongs to the day before.
  return (time >= start && sleep.days.includes(today)) || (time < end && sleep.days.includes((today + 6) % 7));
}

/** Everything is muted by hand, for a while or until it is turned on again. The server reads it the same way (account.mjs). */
export function isPaused({ paused, pausedUntil }: Pick<NotificationPrefs, "paused" | "pausedUntil"> = current.notifications, now = Date.now()) {
  return paused && !(Date.parse(pausedUntil ?? "") <= now);
}

/** Whether an alert of this kind may be shown right now. */
export function alertAllowed(kind: NotificationKind, fromFollowed: boolean) {
  const { messagesOnly, followedOnly, off } = current.notifications;
  if (isPaused() || isSleeping() || off.includes(kind)) return false;
  if (messagesOnly && kind !== "messages" && kind !== "requests") return false;
  return !followedOnly || fromFollowed;
}

function show(next: Prefs) {
  const theme = next.colorTheme !== current.colorTheme;
  current = next;
  localStorage.setItem(storageKey, JSON.stringify(current));
  if (theme) {
    tryingOn = null;
  }
  applyPrefs();
  listeners.forEach((listener) => listener());
}

export function setPrefs(update: Partial<Prefs>) {
  show({ ...current, ...update });
  if (!account) return;
  const at = Date.now();
  for (const key of Object.keys(update) as (keyof Prefs)[]) if (!deviceOnly.has(key)) unsaved.set(key, at);
  if (!unsaved.size) return;
  rememberUnsaved();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void savePrefs(), 500);
}

// ---------- The same settings on every device ----------
const deviceOnly = new Set<keyof Prefs>(["microphoneId", "powerSaving", "saveBelow", "mediaCacheMB", "autoRemove", "roaming", "autoDownload", "saveToGallery"]);
/** Changes that have not reached the account yet, and when each was made here. They are also written to this device, so closing or reloading the page inside the half second before the save does not lose them. */
const unsaved = new Map<keyof Prefs, number>();
const syncedKey = "inchat-prefs-synced";
function rememberUnsaved() {
  try {
    if (unsaved.size) localStorage.setItem(unsavedKey, JSON.stringify(Object.fromEntries(unsaved)));
    else localStorage.removeItem(unsavedKey);
  } catch { /* No room: the change is still saved from memory. */ }
}
function recallUnsaved() {
  try {
    const kept = JSON.parse(localStorage.getItem(unsavedKey) ?? "{}") as Record<string, unknown>;
    for (const [key, at] of Object.entries(kept)) if (key in defaults && !deviceOnly.has(key as keyof Prefs) && typeof at === "number") unsaved.set(key as keyof Prefs, at);
  } catch { /* Nothing kept. */ }
}
/** The time the account's settings had when this device last saw them (the server's clock). */
const syncedAt = () => { try { return localStorage.getItem(syncedKey) ?? ""; } catch { return ""; } };
const markSynced = (updatedAt: string | null | undefined) => { try { localStorage.setItem(syncedKey, updatedAt ?? ""); } catch { /* Not kept. */ } };
/** Tells this page's own saves apart from another device's. */
export const prefsSource = Math.random().toString(36).slice(2, 12);
let account = "";
/** The person signed in now, or "" when nobody is. */
export const prefsAccount = () => account;
let saveTimer = 0;

async function savePrefs() {
  window.clearTimeout(saveTimer);
  if (!account || !unsaved.size) return;
  const sent = new Map(unsaved);
  unsaved.clear();
  try {
    const { updatedAt } = await api.savePrefs(account, Object.fromEntries([...sent.keys()].map((key) => [key, current[key]])), prefsSource);
    markSynced(updatedAt);
    rememberUnsaved();
  } catch {
    // Kept on this device for now; tried again with the next change, when the connection is back, or when INChat opens again.
    for (const [key, at] of sent) if (!unsaved.has(key)) unsaved.set(key, at);
  }
}

/** The page is closing or going to the background: send what waits right now, in a request that outlives the page. */
function saveNow() {
  window.clearTimeout(saveTimer);
  if (!account || !unsaved.size) return;
  rememberUnsaved();
  api.savePrefsNow(account, Object.fromEntries([...unsaved.keys()].map((key) => [key, current[key]])), prefsSource);
}

/** Reads the account's settings, for example after another device changed one. */
export async function pullPrefs() {
  if (!account) return;
  const owner = account;
  const { prefs, updatedAt } = await api.getPrefs(owner);
  if (account !== owner) return;
  // A change made here that the account has not seen stays, unless the account was changed after it (by another device).
  const untouched = (updatedAt ?? "") === syncedAt();
  const served = Date.parse(updatedAt ?? "") || 0;
  if (!untouched) for (const [key, at] of [...unsaved]) if (at <= served) unsaved.delete(key);
  rememberUnsaved();
  const incoming = Object.fromEntries(Object.entries(tidy(prefs)).filter(([key]) => key in defaults && !deviceOnly.has(key as keyof Prefs) && !unsaved.has(key as keyof Prefs)));
  if (Object.keys(incoming).length) show({ ...current, ...incoming });
  // The first device to sign in brings the settings it already has.
  else if (!Object.keys(prefs).length) {
    const now = Date.now();
    for (const key of Object.keys(current) as (keyof Prefs)[]) if (!deviceOnly.has(key) && current[key] !== defaults[key]) unsaved.set(key, now);
  }
  markSynced(updatedAt);
  if (unsaved.size) void savePrefs();
}

/** Call when someone signs in (their id) or out (""). */
export function setPrefsAccount(userId: string) {
  if (userId === account) return;
  account = userId;
  unsaved.clear();
  window.clearTimeout(saveTimer);
  if (!userId || isSupabaseChatMode) { account = ""; return; }
  // Settings left behind by someone else who used this device are not this person's.
  const owner = localStorage.getItem(ownerKey);
  if (owner && owner !== userId) {
    show({ ...defaults, microphoneId: current.microphoneId, powerSaving: current.powerSaving, saveBelow: current.saveBelow, mediaCacheMB: current.mediaCacheMB, autoRemove: current.autoRemove, roaming: current.roaming, autoDownload: current.autoDownload, saveToGallery: current.saveToGallery });
    markSynced("");
    rememberUnsaved();
  } else recallUnsaved();
  localStorage.setItem(ownerKey, userId);
  void pullPrefs().catch(() => undefined);
}
window.addEventListener("online", () => void savePrefs());
window.addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveNow(); });

export function usePrefs() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, getPrefs);
}

/** Runs a theme change as one picture fading (or, on a computer, opening) into another where the browser supports it. */
export function revealThemeChange(change: () => void, x = window.innerWidth, y = 0) {
  const doc = document as Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };
  // The new colours are put on everything at once, with nothing on the page changing colour by itself.
  root.dataset.themeChange = "";
  const done = () => { delete root.dataset.themeChange; };
  if (!doc.startViewTransition || document.hidden || !mayMove("interface")) {
    change();
    window.setTimeout(done, 60);
    return;
  }
  root.style.setProperty("--reveal-x", `${x}px`);
  root.style.setProperty("--reveal-y", `${y}px`);
  doc.startViewTransition(change).finished.catch(() => undefined).finally(done);
}

let audioContext: AudioContext | null = null;

/** Runs `play` once sound may be heard. A sound that had to wait for a later tap is dropped, so an old one never surprises. */
function withSound(play: (context: AudioContext) => void) {
  try {
    audioContext ??= new AudioContext();
    const context = audioContext;
    if (context.state === "running") { play(context); return; }
    const asked = Date.now();
    void context.resume().then(() => { if (Date.now() - asked < 1000) play(context); }).catch(() => undefined);
  } catch {
    // No sound then.
  }
}

/** Browsers keep a page silent until it is touched, and phones again after a call or a while away: every touch makes sure sound is on. */
export function keepSoundReady() {
  let making = 0;
  const wake = () => {
    if (audioContext?.state === "running") return;
    // Making the sound system takes about 6 ms of a phone's time (37 ms at a 6x slower one), so the first touch only
    // asks for it, a moment after its own answer is on the screen. The page counts as touched from then on.
    if (!audioContext) {
      if (!making) making = window.setTimeout(() => {
        try { audioContext ??= new AudioContext(); void audioContext.resume().catch(() => undefined); } catch { /* No sound then. */ }
      }, 250);
      return;
    }
    void audioContext.resume().catch(() => undefined);
  };
  const touches = ["pointerup", "touchend", "keydown"] as const;
  touches.forEach((name) => window.addEventListener(name, wake, { capture: true, passive: true }));
  return () => touches.forEach((name) => window.removeEventListener(name, wake, { capture: true }));
}

/** Plays one short tone, `after` seconds from now. */
function tone(from: number, to: number, seconds: number, volume: number, type: OscillatorType = "sine", after = 0) {
  withSound((context) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + after;
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.6);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + seconds);
  });
}

/** A soft rush of air, for things that fly away or crumble. */
function hush(seconds: number, volume: number, pitch: number) {
  withSound((context) => {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) data[index] = (Math.random() * 2 - 1) * (1 - index / data.length) ** 2;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    filter.type = "bandpass";
    filter.frequency.value = pitch;
    gain.gain.value = volume;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start();
  });
}

/** One note of a ringing call. `even`: it stays as loud as it began and then stops, like the tone of a phone line. */
export function playTone(pitch: number, seconds: number, volume: number, after = 0, even = false) {
  if (!even) { tone(pitch, pitch, seconds, volume, "triangle", after); return; }
  withSound((context) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + after;
    oscillator.frequency.value = pitch;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.02);
    gain.gain.setValueAtTime(volume, start + seconds - 0.03);
    gain.gain.linearRampToValueAtTime(0, start + seconds);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + seconds);
  });
}

/** The two notes of a new message, loud enough to be heard with the phone on a table. */
export function playMessageSound() {
  tone(1047, 1047, 0.22, 0.3);
  tone(1568, 1568, 0.45, 0.3, "sine", 0.11);
}

/** The app's own little sounds. Off in Settings › Look and feel › Sounds. */
export function playSound(kind: "send" | "dust" | "glass" | "paper" | "pop" | "lock") {
  if (!current.appSounds) return;
  if (kind === "send") tone(420, 860, 0.13, 0.05);
  else if (kind === "lock") tone(660, 990, 0.08, 0.04);
  else if (kind === "pop") tone(300, 90, 0.12, 0.12);
  else if (kind === "glass") { hush(0.25, 0.22, 5200); tone(2600, 3400, 0.18, 0.03, "triangle"); }
  else if (kind === "paper") hush(0.32, 0.2, 1900);
  else hush(0.45, 0.12, 900);
}

/** A short buzz on phones. Off in Settings › Look and feel › Vibration. */
export function buzz(pattern: number | number[] = 12) {
  if (current.vibration) navigator.vibrate?.(pattern);
}

/** The theme being tried on in Settings, if any. */
export function useThemeOnTrial() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, themeOnTrial);
}
