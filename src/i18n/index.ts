// INChat's own words in English or Telugu. The English sentence is the key, so anything not translated yet stays readable.
import { getPrefs, setPrefs } from "../utils/prefs";
import { te } from "./te";
import { teMore } from "./teMore";
import { teSealed } from "./teSealed";

/** te.ts wins when several files have the same sentence. */
const words: Record<string, string> = { ...teSealed, ...teMore, ...te };

export type Language = "en" | "te";
export const languages: { id: Language; name: string; english: string }[] = [
  { id: "en", name: "English", english: "English" },
  { id: "te", name: "తెలుగు", english: "Telugu" },
];

/** The words for the chosen language. `{name}` parts are filled from `values`. */
export function t(text: string, values?: Record<string, string | number>) {
  const said = getPrefs().language === "te" ? words[text] ?? text : text;
  return values ? said.replace(/\{(\w+)\}/g, (whole, key: string) => key in values ? String(values[key]) : whole) : said;
}

export function setLanguage(language: Language) {
  setPrefs({ language });
}

/** Keeps the page's language mark in step, for screen readers and fonts. */
export function markLanguage(language: Language) {
  document.documentElement.lang = language;
}
