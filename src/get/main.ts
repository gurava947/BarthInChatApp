// The install page (get/index.html): day or night and the language as the app keeps them, and the way to put INChat on
// this phone. Without React, so that it opens at once.
import { teGet } from "../i18n/teGet";
import { currentThemeId, dressApp, themeById } from "../theme/themes";
import { keepPrefs, keptPrefs } from "../utils/keptPrefs";
import { gradients, patterns, scenes, wallOf } from "../data/wallpapers";
import { pickWall, suits } from "../utils/pickWall";
import { keepWhole } from "../utils/noCopy";

const version = "1.7"; // versionName in android/app/build.gradle
const root = document.documentElement;
keepWhole(document);
const find = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const kept = keptPrefs();
const phoneIsDark = window.matchMedia("(prefers-color-scheme: dark)");
const moreContrast = window.matchMedia("(prefers-contrast: more)");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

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

// Behind the page and in the sample chat hangs one of the app's chat wallpapers, another one each time the page opens.
const walls: { id: string; background?: string }[] = [...patterns.map(({ id }) => ({ id })), ...scenes, ...gradients];
const wallKey = "inchat-get-wall";
let hung: (typeof walls)[number] | null = null;
function hang() {
  if (hung && suits(hung, night)) return;
  let last = "";
  try { last = localStorage.getItem(wallKey) ?? ""; } catch { /* a private window */ }
  hung = pickWall(walls, night, last);
  try { localStorage.setItem(wallKey, hung.id); } catch { /* then the same one may come again */ }
  const { paint = "", mask = "none", size } = wallOf(hung.id, "", night, "");
  for (const wall of document.querySelectorAll<HTMLElement>(".wall")) {
    wall.style.background = paint;
    const pattern = wall.firstElementChild as HTMLElement;
    pattern.hidden = mask === "none";
    pattern.style.maskImage = pattern.style.webkitMaskImage = mask;
    pattern.style.maskSize = pattern.style.webkitMaskSize = size ? `${size}px` : "";
  }
  root.dataset.wall = "1";
}

function show() {
  hang();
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
  install();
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

const agent = navigator.userAgent;
const phone = /android/i.test(agent) ? "android" : /iphone|ipad|ipod/i.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iphone" : "other";
/** This page is open inside an installed INChat, not in a browser tab. */
const inApp = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
document.querySelectorAll<HTMLElement>("[data-phone]").forEach((part) => { part.hidden = part.dataset.phone !== phone; });
// Add to Home Screen is Safari's; an iPhone's other browsers are sent there first.
find("safari").hidden = !/crios|fxios|edgios|opios|fban|fbav|instagram/i.test(agent);

/** The browser's own offer to install, kept until the button is tapped. It can be used once. */
type Offer = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let offer: Offer | null = null;
/** The version of the Android app on this phone; "" where it is not there, or the browser does not say. */
let android = "";
/** INChat as installed by the browser. */
let web: "" | "installing" | "installed" = "";
let declined = false;
/** The download of the Android app has been asked for. */
let fetching = false;
let stepsOpen = false;

function install() {
  const old = android !== "" && android !== version;
  const ready = android !== "" && !old;
  // The one main button: the browser's offer first, then the Android app's file, or the steps of an iPhone.
  const way = ready || (!old && (web || inApp)) ? "" : old || fetching ? "apk" : offer ? "offer" : phone === "android" ? "apk" : phone === "iphone" ? "steps" : "";
  const open = find<HTMLAnchorElement>("open");
  open.hidden = !(ready || (inApp && !old));
  open.href = ready ? `intent://${location.host}/#Intent;scheme=https;package=com.gurava947.inchat;end` : "/";
  const button = find("install");
  button.hidden = way !== "offer" && way !== "steps";
  if (way === "steps") button.setAttribute("aria-expanded", String(stepsOpen)); else button.removeAttribute("aria-expanded");
  find("file").hidden = way !== "apk";
  find("word-new").hidden = old;
  find("word-update").hidden = !old;
  find("apk").hidden = way !== "offer" || phone !== "android";
  find("steps").hidden = way !== "apk" || phone !== "android";
  find("ios").hidden = way !== "steps" || !stepsOpen;
  find("facts").textContent = way === "offer" ? t("Free. Your browser installs it in a few seconds.") : way === "apk" ? t("Free, under 2 MB, for Android 7 and later") : "";
  const said = ready ? t("INChat is on this phone. You can close this page.")
    : fetching ? t("The download has started. When it is done, tap INChat.apk.")
    : web === "installing" ? t("Installing. INChat will appear on your Home screen.")
    : web ? t("INChat is installed. Open it from your Home screen.")
    : inApp ? t("INChat is installed on this device.")
    : declined ? t("Not installed. You can install it later from your browser's menu.")
    : phone === "other" ? t("Open this link on your phone: barth-in-chat-app.vercel.app/get")
    : "";
  // Written only when it changes, so that a screen reader says it once. The address is kept on one line.
  if (find("said").textContent !== said) find("said").replaceChildren(...said.split(/(\S+\.app\/get)/).map((part, index) => index % 2 ? Object.assign(document.createElement("b"), { textContent: part }) : part));
}

function appear(element: Element) {
  if (!still.matches) element.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
}

/** Makes a change to the page, then lets each part that moved glide from where it was. */
function slide(change: () => void) {
  const parts = [...document.querySelectorAll("main > section > *")];
  const before = parts.map((part) => part.getClientRects()[0]?.top);
  change();
  if (still.matches) return;
  parts.forEach((part, index) => {
    const from = before[index], to = part.getClientRects()[0]?.top;
    if (from !== undefined && to !== undefined && from !== to) part.animate([{ transform: `translateY(${from - to}px)` }, { transform: "none" }], { duration: 200, easing: "ease-out" });
  });
}

async function look() {
  const asks = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<{ platform: string; id?: string; version?: string }[]> };
  const apps = (await asks.getInstalledRelatedApps?.().catch(() => [])) ?? [];
  const app = apps.find((item) => item.id === "com.gurava947.inchat");
  android = app ? app.version || version : "";
  if (apps.some((item) => item.platform === "webapp")) web = "installed";
  install();
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offer = event as Offer;
  declined = false;
  install();
});
window.addEventListener("appinstalled", () => {
  offer = null;
  web = "installed";
  install();
});
find("install").onclick = async () => {
  if (!offer) {
    stepsOpen = !stepsOpen;
    slide(install);
    if (stepsOpen) appear(find("ios"));
    return;
  }
  const asked = offer;
  offer = null;
  try {
    await asked.prompt();
    if ((await asked.userChoice).outcome === "accepted") web ||= "installing"; else declined = true;
  } catch {
    // The browser would not show it after all: the page goes on to the other way.
  }
  install();
};
find("file").onclick = find("apk").onclick = () => {
  fetching = true;
  install();
};
find("open").onclick = () => { if (android) setTimeout(() => window.close(), 1200); };

// The questions stay the browser's own <details>, for keyboards and screen readers. Here they open and close without a
// jump: the answer fades and what stands below glides to its place. Only transform and opacity move.
document.querySelectorAll("details").forEach((box) => {
  const answer = box.querySelector("p")!;
  let leaving: Animation | undefined;
  const settle = () => {
    box.classList.remove("closing");
    leaving?.cancel();
    leaving = undefined;
  };
  box.querySelector("summary")!.addEventListener("click", (event) => {
    if (still.matches) return;
    event.preventDefault();
    if (leaving) settle(); // Tapped again while closing: it stays open.
    else if (!box.open) {
      slide(() => { box.open = true; });
      appear(answer);
    } else {
      box.classList.add("closing");
      leaving = answer.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px)" }], { duration: 150, easing: "ease-in", fill: "forwards" });
      leaving.onfinish = () => {
        slide(() => { box.open = false; });
        settle();
      };
    }
  });
});

// Coming back from the installer, the page says that the app is there.
document.addEventListener("visibilitychange", () => { if (!document.hidden) void look(); });
show();
void look();
