// Notifications that arrive while INChat is closed.
import { api } from "../services/api";
import { onHomeScreen } from "./androidApp";

export { androidApp, onAndroid, onHomeScreen } from "./androidApp";

export type PushState = "unsupported" | "install" | "denied" | "off" | "on";

export const onIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const worker = async () => "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() ?? null : null;

export async function pushState(): Promise<PushState> {
  if (onIphone() && !onHomeScreen()) return "install";
  if (!("Notification" in window) || !("PushManager" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return await (await worker())?.pushManager.getSubscription() ? "on" : "off";
}

function bytes(base64: string) {
  const text = atob((base64 + "=".repeat((4 - base64.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0));
}

const pause = (time: number) => new Promise((resolve) => window.setTimeout(resolve, time));
/** Counts the times notifications were switched, so that an older attempt still waiting can tell it is out of date. */
let latest = 0;

/** A browser that has just started may not reach its notification service at once, so this keeps trying for a minute. */
async function subscribe(registration: ServiceWorkerRegistration, key: ReturnType<typeof bytes>) {
  const mine = ++latest;
  const ask = () => registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  for (const wait of [2_000, 8_000, 20_000, 30_000]) {
    try {
      return await ask();
    } catch (error) {
      // Anything else, such as a refused permission, does not get better by asking again.
      if (!(error instanceof DOMException) || error.name !== "AbortError") throw error;
    }
    await pause(wait);
    if (mine !== latest) return registration.pushManager.getSubscription();
  }
  return ask();
}

/** Subscribes this device. False when this browser cannot do it. */
export async function turnOnPush(userId: string): Promise<boolean> {
  const registration = await worker();
  if (!registration || !("PushManager" in window)) return false;
  await navigator.serviceWorker.ready;
  const key = bytes((await api.pushKey()).key);
  let subscription = await registration.pushManager.getSubscription();
  const used = subscription?.options.applicationServerKey;
  if (subscription && used && new Uint8Array(used).some((value, index) => value !== key[index])) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await subscribe(registration, key);
  if (!subscription) return false;
  await api.subscribePush(userId, subscription.toJSON(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  return true;
}

export async function turnOffPush(userId: string) {
  latest += 1;
  const subscription = await (await worker())?.pushManager.getSubscription();
  if (!subscription) return;
  await api.unsubscribePush(userId, subscription.endpoint).catch(() => undefined);
  await subscription.unsubscribe().catch(() => undefined);
}

/** Shows a notification from the page itself. Phones only allow it through the service worker. */
export async function showNotice(title: string, { body = "", tag, url, silent = false }: { body?: string; tag: string; url: string; silent?: boolean }) {
  const options = { body, tag: silent ? `${tag}~quiet` : tag, renotify: true, silent, icon: "/icon-192.png", badge: "/badge.png", data: { url } };
  try {
    const registration = await worker();
    if (registration) await registration.showNotification(title, options);
    else new Notification(title, { body, tag, silent });
  } catch {
    // No notification then; the message is in the chat.
  }
}

type Reply = { chatId: string; text: string; id: string };
/** Words typed in a notification that only an open INChat could send (public/service-worker.js). Given once, and only for a few minutes. */
export async function takeReply(): Promise<Reply | null> {
  const cache = await caches.open("inchat-state");
  const kept = await cache.match("/reply");
  if (!kept) return null;
  await cache.delete("/reply");
  const { at, ...reply } = await kept.json() as Reply & { at: number };
  return Date.now() - at < 5 * 60_000 ? reply : null;
}

/** A chat that is being read needs no notification any more. */
export async function closeChatNotices(chatId: string) {
  const shown = await (await worker())?.getNotifications().catch(() => []);
  shown?.filter((notice) => notice.tag === `chat-${chatId}` || notice.tag === `chat-${chatId}~quiet`).forEach((notice) => notice.close());
}

/** Opens the permissions page of the Android app (android/, SetupActivity), or only the phone's auto start list; without the app, the page to download it. */
export function openPhoneSetup(only: "" | "autostart" = "") {
  window.location.href = `intent://setup${only && `/${only}`}#Intent;scheme=inchat;package=com.gurava947.inchat;S.browser_fallback_url=${encodeURIComponent(`${window.location.origin}/get/`)};end`;
}
