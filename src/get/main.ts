// The install page (get/index.html): day or night and the language as the app keeps them, and the way to put INChat on
// this phone. Without React, so that it opens at once.
import { teGet } from "../i18n/teGet";
import { currentThemeId, dressApp, themeById } from "../theme/themes";
import { keepPrefs, keptPrefs } from "../utils/keptPrefs";

const version = "1.7"; // versionName in android/app/build.gradle
const root = document.documentElement;
const find = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const kept = keptPrefs();
const phoneIsDark = window.matchMedia("(prefers-color-scheme: dark)");
const moreContrast = window.matchMedia("(prefers-contrast: more)");

// public/get/boot.js set both before the first paint.
let language: "en" | "te" = root.lang === "te" ? "te" : "en";
let night = root.classList.contains("theme-dark");
let mode = kept.themeMode ?? "";

/** The sentence in the chosen language; the English one is the key. */
const t = (text: string, values?: Record<string, string>) =>
  ((language === "te" && teGet[text]) || text).replace(/\{(\w+)\}/g, (whole, key: string) => values?.[key] ?? whole);

// Who sent this link. INChat offers that person after signing in (src/utils/invite.ts).
const by = (new URLSearchParams(location.search).get("by") ?? "").replace(/[^\p{L}\p{M}\p{N}._]/gu, "").slice(0, 30);
if (by) try { localStorage.setItem("inchat-invited-by", by); } catch { /* A private window keeps nothing. */ }

/** Elements marked data-t hold the English sentence, which is looked up each time the language changes. */
const lines = [...document.querySelectorAll<HTMLElement>("[data-t]")].map((element) => [element, element.textContent!.trim()] as const);

function show() {
  const theme = currentThemeId(kept.colorTheme ?? "normal");
  dressApp(theme, Boolean(kept.highContrast) || moreContrast.matches);
  root.classList.toggle("theme-dark", night);
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = themeById(theme)[night ? "night" : "day"].bg;
  root.lang = language;
  for (const [element, english] of lines) element.textContent = t(english);
  document.querySelectorAll<HTMLElement>("[data-language]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.language === language)));
  document.title = t("Get INChat");
  const lamp = find("lamp");
  lamp.setAttribute("aria-pressed", String(night));
  lamp.setAttribute("aria-label", night ? t("Switch to day mode") : t("Switch to night mode"));
  lamp.title = night ? t("Day mode") : t("Night mode");
  find("invited").hidden = !by;
  find("invited").textContent = t("@{name} invited you to INChat", { name: by });
}

document.querySelectorAll<HTMLElement>("[data-language]").forEach((button) => {
  button.onclick = () => {
    language = button.dataset.language === "te" ? "te" : "en";
    keepPrefs({ language });
    show();
  };
});
find("lamp").onclick = () => {
  night = !night;
  mode = night ? "dark" : "light";
  keepPrefs({ themeMode: mode });
  show();
};
// Until day or night is chosen here or in the app, the phone's own setting is followed.
phoneIsDark.addEventListener("change", () => {
  if (mode === "dark" || mode === "light" || mode === "schedule") return;
  night = phoneIsDark.matches;
  show();
});
show();

const agent = navigator.userAgent;
const phone = /android/i.test(agent) ? "android" : /iphone|ipad|ipod/i.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iphone" : "other";
document.querySelectorAll<HTMLElement>("[data-phone]").forEach((part) => { part.hidden = part.dataset.phone !== phone; });
if (phone === "android") {
  find<HTMLAnchorElement>("open").href = `intent://${location.host}/#Intent;scheme=https;package=com.gurava947.inchat;end`;
  find("open").onclick = () => { setTimeout(() => window.close(), 1200); };
  find("file").onclick = () => { find("going").hidden = false; };
  // Coming back from the installer, the page says that the app is there.
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void look(); });
  void look();
}

/** "": the Android app is not on this phone, or the browser does not say. Otherwise its version. */
async function installed() {
  const asks = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<{ id?: string; version?: string }[]> };
  try {
    const app = (await asks.getInstalledRelatedApps?.())?.find((item) => item.id === "com.gurava947.inchat");
    return app ? app.version || version : "";
  } catch {
    return "";
  }
}

async function look() {
  const found = await installed();
  const old = Boolean(found) && found !== version;
  const ready = Boolean(found) && !old;
  find("open").hidden = find("here").hidden = !ready;
  find("file").hidden = find("steps").hidden = ready;
  if (ready) find("going").hidden = true;
  find("word-new").hidden = old;
  find("word-update").hidden = !old;
}
