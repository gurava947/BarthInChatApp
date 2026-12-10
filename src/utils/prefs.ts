// Device-level appearance, chat, notification and media preferences.
import { useSyncExternalStore } from "react";

/** Colour themes: accent plus the gradient used for your own bubbles. "classic" keeps the original look. */
export const colorThemes = [
  { id: "classic", label: "Classic", emoji: "🏠", color: "", gradient: "" },
  { id: "leaf", label: "Leaf", emoji: "🐥", color: "#4c9a52", gradient: "linear-gradient(135deg, #5aa457, #4c8f4a)" },
  { id: "frost", label: "Frost", emoji: "⛄", color: "#3a86c8", gradient: "linear-gradient(135deg, #4a7fc0, #4aa0b5)" },
  { id: "violet", label: "Diamond", emoji: "💎", color: "#7c6ae6", gradient: "linear-gradient(135deg, #6d78d8, #8a62c9)" },
  { id: "teal", label: "Wizard", emoji: "🧙", color: "#2f9c86", gradient: "linear-gradient(135deg, #2f9c86, #5a9470)" },
  { id: "rose", label: "Tulip", emoji: "🌷", color: "#d4588a", gradient: "linear-gradient(135deg, #c0538f, #d37a55)" },
  { id: "plum", label: "Heart", emoji: "💜", color: "#9b59d0", gradient: "linear-gradient(135deg, #8a4fc4, #c2569b)" },
  { id: "amber", label: "Holiday", emoji: "🎄", color: "#c67a22", gradient: "linear-gradient(135deg, #c8642f, #b98a2a)" },
  { id: "neon", label: "Arcade", emoji: "🎮", color: "#6b78e8", gradient: "linear-gradient(135deg, #d65a8c, #5aa8c4)" },
  { id: "sky", label: "Palette", emoji: "🎨", color: "#2f8fe0", gradient: "linear-gradient(135deg, #2f8fe0, #3f74d6)" },
] as const;

export const nameColors = ["#e0793c", "#d4588a", "#8b6ce0", "#3a86c8", "#2f9c86", "#4c9a52"];
export const appIcons = [
  { id: "default", label: "Default", from: "#f9a03f", to: "#7b3fe4" },
  { id: "vintage", label: "Vintage", from: "#3b9ddd", to: "#2a6fb0" },
  { id: "aqua", label: "Aqua", from: "#2ec4b6", to: "#1789a8" },
  { id: "night", label: "Night", from: "#39394a", to: "#0f0f17" },
] as const;
export const swipeActions = ["archive", "pin", "mute", "delete", "read", "folder", "off"] as const;
export type SwipeAction = typeof swipeActions[number];
export type ChatFolder = { id: string; name: string; chatIds: string[] };

export type NotificationKind = "likes" | "comments" | "reposts" | "follows" | "requests" | "messages";
export type NotificationPrefs = {
  paused: boolean;
  messagesOnly: boolean;
  followedOnly: boolean;
  off: NotificationKind[];
  /** Quiet hours: local times "HH:MM" and the weekdays (0 = Sunday) they start on. */
  sleep: { on: boolean; start: string; end: string; days: number[] };
};

export type Prefs = {
  notifications: NotificationPrefs;
  themeMode: "light" | "dark" | "system" | "schedule" | "";
  colorTheme: typeof colorThemes[number]["id"];
  textSize: number;
  bubbleRadius: number;
  wallpaper: "doodle" | "dots" | "waves" | "plain";
  nameColor: string;
  appIcon: typeof appIcons[number]["id"];
  chatListLines: 2 | 3;
  swipeAction: SwipeAction;
  animations: boolean;
  powerSaving: boolean;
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
  folders: ChatFolder[];
  recentChats: string[];
  recentEmojis: string[];
  /** Deleting: ask first, what "Delete" does by default, and how long Undo stays on screen. */
  deleteConfirm: boolean;
  deleteDefault: "ask" | "me" | "everyone";
  deleteUndoSeconds: 0 | 5 | 10;
  deleteAnimation: "dust" | "slide" | "none";
  reelsAutoScroll: boolean;
  reduceMotion: boolean;
  wallpaperDim: number;
};

const defaults: Prefs = {
  notifications: { paused: false, messagesOnly: false, followedOnly: false, off: [], sleep: { on: false, start: "22:00", end: "07:00", days: [0, 1, 2, 3, 4, 5, 6] } },
  themeMode: "",
  colorTheme: "classic",
  textSize: 14,
  bubbleRadius: 17,
  wallpaper: "doodle",
  nameColor: nameColors[0],
  appIcon: "default",
  chatListLines: 2,
  swipeAction: "archive",
  animations: true,
  powerSaving: false,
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
  folders: [],
  recentChats: [],
  recentEmojis: [],
  deleteConfirm: true,
  deleteDefault: "ask",
  deleteUndoSeconds: 5,
  deleteAnimation: "dust",
  reelsAutoScroll: false,
  reduceMotion: false,
  wallpaperDim: 0,
};
const storageKey = "inchat-prefs";
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Partial<Prefs> };
  } catch {
    return defaults;
  }
}

let current = load();

export const animationsEnabled = () => current.animations && !current.powerSaving && !current.reduceMotion
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function applyPrefs() {
  const root = document.documentElement;
  const theme = colorThemes.find((option) => option.id === current.colorTheme) ?? colorThemes[0];
  root.classList.toggle("has-accent", Boolean(theme.color));
  root.classList.toggle("no-animations", !current.animations || current.powerSaving || current.reduceMotion);
  root.style.setProperty("--wallpaper-dim", String(Math.min(0.8, Math.max(0, current.wallpaperDim)) ));
  for (const [name, value] of [["--accent", theme.color], ["--accent-gradient", theme.gradient]]) {
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }
  root.dataset.wallpaper = current.wallpaper;
  root.style.setProperty("--message-size", `${current.textSize}px`);
  root.style.setProperty("--bubble-radius", `${current.bubbleRadius}px`);
  root.style.setProperty("--name-color", current.nameColor);
  const icon = appIcons.find((option) => option.id === current.appIcon) ?? appIcons[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop stop-color="${icon.from}"/><stop offset="1" stop-color="${icon.to}"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#g)"/><text x="32" y="42" font-family="Arial" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">IN</text></svg>`;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.type = "image/svg+xml";
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const getPrefs = () => current;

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

/** Whether an alert of this kind may be shown right now. */
export function alertAllowed(kind: NotificationKind, fromFollowed: boolean) {
  const { paused, messagesOnly, followedOnly, off } = current.notifications;
  if (paused || isSleeping() || off.includes(kind)) return false;
  if (messagesOnly && kind !== "messages" && kind !== "requests") return false;
  return !followedOnly || fromFollowed;
}

export function setPrefs(update: Partial<Prefs>) {
  current = { ...current, ...update };
  localStorage.setItem(storageKey, JSON.stringify(current));
  applyPrefs();
  listeners.forEach((listener) => listener());
}

export function usePrefs() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, getPrefs);
}

/** Runs a theme change as a circular reveal from the pressed point where the browser supports it. */
export function revealThemeChange(change: () => void, x = window.innerWidth, y = 0) {
  const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
  if (!doc.startViewTransition || !animationsEnabled()) return change();
  document.documentElement.style.setProperty("--reveal-x", `${x}px`);
  document.documentElement.style.setProperty("--reveal-y", `${y}px`);
  doc.startViewTransition(change);
}

let audioContext: AudioContext | null = null;

export function playMessageSound() {
  try {
    audioContext ??= new AudioContext();
    const context = audioContext;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(1320, context.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.2);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.2);
  } catch {
    // Sound is optional; browsers may block it before the first interaction.
  }
}
