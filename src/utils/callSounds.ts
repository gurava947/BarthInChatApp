// What a call sounds like before it is answered: the tone the caller hears, and the ringtone of the one who is called.
import { buzz, playTone } from "./prefs";
import { t } from "../i18n";
import { androidApp } from "./androidApp";
import { pushState } from "./push";

/** The Android app from this version on can ring with the phone's own ringtone while INChat is open (android/, NoticeService). */
const appThatRings = 8;
const phoneCanRing = () => androidApp() >= appThatRings && "Notification" in window && Notification.permission === "granted";

function every(milliseconds: number, play: () => void) {
  play();
  const timer = window.setInterval(play, milliseconds);
  return () => window.clearInterval(timer);
}

/** Two soft beats and a pause, as on the phone in India, until the other side answers. Returns a function that stops it. */
export const ringBack = () => every(3000, () => {
  for (const after of [0, 0.6]) for (const pitch of [400, 425]) playTone(pitch, 0.4, 0.09, after, true);
});

/** INChat's own ringtone. */
const ownRing = () => every(3200, () => {
  [659, 784, 988, 784, 659, 784, 988, 1319].forEach((pitch, index) => playTone(pitch, 0.32, 0.26, index * 0.19));
  buzz([400, 200, 400]);
});

const notices = async (callId: string) => (await (await navigator.serviceWorker?.getRegistration())?.getNotifications() ?? []).filter(({ tag }) => tag.split("~")[0] === `call-${callId}`);

/** The notice of the ringing before this one is on its way out; a new one waits for that, or it would go with it. */
let cleared: Promise<unknown> = Promise.resolve();
/** Rings for a call that comes in while INChat is open, until the returned function is called. */
export function ringFor(call: { id: string; name: string; kind: string }) {
  let over = false;
  let stopOwn = () => {};
  const phone = async () => {
    if (!phoneCanRing()) return false;
    await cleared;
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    // Out of sight, the notice that was pushed to the phone rings already.
    if (document.hidden && await pushState() === "on") return true;
    if (over) return true;
    await registration.showNotification(call.name, { body: call.kind === "video" ? t("Incoming video call") : t("Incoming voice call"), tag: `call-${call.id}~open`, icon: "/icon-192.png", badge: "/badge.png", data: { kind: "call", url: `/?call=${call.id}` } });
    return true;
  };
  void phone().catch(() => false).then((rings) => {
    if (!rings && !over) stopOwn = ownRing();
    if (over) void silence();
  });
  const silence = () => cleared = notices(call.id).then((list) => list.forEach((notice) => notice.close())).catch(() => undefined);
  return () => { over = true; stopOwn(); navigator.vibrate?.(0); void silence(); };
}
