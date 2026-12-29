// INChat's own words in English or Telugu. The English sentence is the key, so anything not translated yet stays readable.
import { getPrefs, setPrefs, showAgain } from "../utils/prefs";

/** The Telugu words come only to a phone that shows Telugu. */
let words: Record<string, string> = {};
let coming: Promise<void> | null = null;
export function loadWords(): Promise<void> {
  coming ??= import("./telugu").then(({ telugu }) => { words = telugu; showAgain(); }, () => { coming = null; });
  return coming;
}

export type Language = "en" | "te";
export const languages: { id: Language; name: string; english: string }[] = [
  { id: "en", name: "English", english: "English" },
  { id: "te", name: "తెలుగు", english: "Telugu" },
];

/** A sentence with its `{name}` parts filled from `values`. On its own it is for words that are sent or stored, which stay English. */
export function fill(text: string, values?: Record<string, string | number>) {
  return values ? text.replace(/\{(\w+)\}/g, (whole, key: string) => key in values ? String(values[key]) : whole) : text;
}

/** The words for the chosen language. `{name}` parts are filled from `values`. */
export function t(text: string, values?: Record<string, string | number>) {
  if (getPrefs().language === "te" && !coming) void loadWords();
  return fill(getPrefs().language === "te" ? words[text] ?? text : text, values);
}

export async function setLanguage(language: Language) {
  if (language === "te") await loadWords();
  setPrefs({ language });
}

/** Keeps the page's language mark in step, for screen readers and fonts. */
export function markLanguage(language: Language) {
  document.documentElement.lang = language;
}
