// What a call sounds like before it is answered: the tone the caller hears, and the ringtone of the one who is called.
import { buzz, playTone } from "./prefs";
import { t } from "../i18n";
import { onAndroid, onHomeScreen, pushState } from "./push";

/** The Android app from this version on can ring with the phone's own ringtone while INChat is open (android/, NoticeService). */
const appThatRings = 8;
const versionKey = "inchat-android-app";
/** The Android app opens INChat with ?app=<its version>. Read once at the start, and taken out of the address. */
export function noteAndroidApp() {
  const address = new URL(window.location.href);
  const version = Number(address.searchParams.get("app"));
  if (!Number.isInteger(version) || version < 1) return;
  try { localStorage.setItem(versionKey, String(version)); } catch { /* not kept */ }
  address.searchParams.delete("app");
  window.history.replaceState(window.history.state, "", address);
}
function phoneCanRing() {
  try { return onAndroid() && onHomeScreen() && Number(localStorage.getItem(versionKey)) >= appThatRings && Notification.permission === "granted"; } catch { return false; }
}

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

/** Rings for a call that comes in while INChat is open, until the returned function is called. */
export function ringFor(call: { id: string; name: string; kind: string }) {
  let over = false;
  let stopOwn = () => {};
  const phone = async () => {
    if (!phoneCanRing()) return false;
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
  const silence = () => notices(call.id).then((list) => list.forEach((notice) => notice.close())).catch(() => undefined);
  return () => { over = true; stopOwn(); navigator.vibrate?.(0); void silence(); };
}
