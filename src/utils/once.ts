// View-once photos are shown by the Android app itself (android/, OnceActivity), on a screen that the phone keeps out of
// screenshots and recordings. A web page has no way to stop a screenshot, so they do not open in one.
import type { OncePass } from "../types";
import { onAndroid } from "./push";

type RelatedApp = { id?: string; platform: string; version?: string };

/** The first version of the app that has that screen (versionName in android/app/build.gradle). */
const firstWith = [1, 3];
export function hasOnceScreen(version = "") {
  const [major = 0, minor = 0] = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  return major > firstWith[0] || (major === firstWith[0] && minor >= firstWith[1]);
}

/** "app": this phone can show it. "get": it could, with the newest INChat app. "": this device cannot. */
export async function onceWay(): Promise<"app" | "get" | ""> {
  if (!onAndroid()) return "";
  const ask = (navigator as Navigator & { getInstalledRelatedApps?: () => Promise<RelatedApp[]> }).getInstalledRelatedApps;
  const apps = await ask?.call(navigator).catch(() => []) ?? [];
  return hasOnceScreen(apps.find((app) => app.id === "com.gurava947.inchat")?.version) ? "app" : "get";
}

/** Only INChat's own app can receive this: the address names its package. */
export function onceLink(userId: string, { mediaId, pass, caption, key }: OncePass) {
  const extras = Object.entries({ media: mediaId, user: userId, pass, caption: caption.slice(0, 1000), key }).filter(([, value]) => value)
    .map(([name, value]) => `S.${name}=${encodeURIComponent(value!)}`);
  return `intent://once#Intent;scheme=inchat;package=com.gurava947.inchat;${extras.join(";")};end`;
}
