// Whether this is the Android app from android/, or INChat in a browser or put on the home screen from one.
const versionKey = "inchat-android-app";

export const onAndroid = () => /android/i.test(navigator.userAgent);
/** INChat runs as an installed app, not in a browser tab. */
export const onHomeScreen = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** The Android app opens INChat with ?app=<its version>. Read once at the start, and taken out of the address. */
export function noteAndroidApp() {
  const address = new URL(window.location.href);
  const version = Number(address.searchParams.get("app"));
  if (!Number.isInteger(version) || version < 1) return;
  try { localStorage.setItem(versionKey, String(version)); } catch { /* not kept */ }
  address.searchParams.delete("app");
  window.history.replaceState(window.history.state, "", address);
}

/** The version of the Android app, 0 without it. Only that app can open the phone's own lists; for anyone else such a link leads to the download page. */
export function androidApp() {
  try { return onAndroid() && onHomeScreen() ? Number(localStorage.getItem(versionKey)) || 0 : 0; } catch { return 0; }
}
