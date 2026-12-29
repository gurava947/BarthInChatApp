// INChat's own words in English or Telugu. The English sentence is the key, so anything not translated yet stays readable.
import { getPrefs, setPrefs, showAgain } from "../utils/prefs";
import { isProblem, speakShortly } from "../utils/shortText";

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

/** Telugu lines that tell of something gone wrong. `isProblem` reads English, so they are noted as they are said. */
const troubles = new Set<string>();

/** The words for the chosen language. `{name}` parts are filled from `values`. */
export function t(text: string, values?: Record<string, string | number>) {
  if (getPrefs().language !== "te") return fill(text, values);
  if (!coming) void loadWords();
  const said = fill(words[text] ?? text, values);
  if (isProblem(fill(text, values))) troubles.add(said);
  return said;
}
speakShortly(t);

/** `isProblem` for a pop-up in either language. A long line may have been cut short on the way, or carry a detail after a colon. */
export function tellsOfProblem(message: string) {
  const start = message.replace(/…$/, "");
  return isProblem(message) || troubles.has(message) || [...troubles].some((line) => message.startsWith(`${line}: `) || line.length > 72 && line.startsWith(start));
}

export async function setLanguage(language: Language) {
  if (language === "te") await loadWords();
  setPrefs({ language });
}

/** Keeps the page's language mark in step, for screen readers and fonts. */
export function markLanguage(language: Language) {
  document.documentElement.lang = language;
}
