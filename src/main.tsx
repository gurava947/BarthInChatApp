import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./styles.css";
import { applyPrefs, getPrefs, prefsAccount } from "./utils/prefs";
import { loadWords } from "./i18n";
import { watchDataUsage } from "./utils/dataUsage";
import { sweepOldFiles } from "./utils/deviceStorage";
import { watchBattery } from "./utils/battery";
import { watchFrames } from "./utils/frames";
import { watchSpeed } from "./utils/speedLog";
import { watchDialogs } from "./utils/ghosts";
import { watchKeyboard, watchTabKey } from "./utils/keyboard";
import { noteAndroidApp, onAndroid, onHomeScreen } from "./utils/androidApp";
import { keepWhole } from "./utils/noCopy";
import { watchPlayers } from "./utils/players";
import { isCovered } from "./utils/playing";

applyPrefs();
watchDialogs();
keepWhole(document);
watchPlayers(document, { session: "mediaSession" in navigator ? navigator.mediaSession : null, oneAtATime: () => getPrefs().pauseOthersWhilePlaying, covered: isCovered });
watchKeyboard();
watchTabKey();
noteAndroidApp();
watchFrames(applyPrefs);
watchSpeed();
watchBattery(applyPrefs);
watchDataUsage();
// Old files leave the cache by the rules of Settings › Storage usage, a few seconds after INChat opens and someone is signed in.
const sweepSoon = (tries = 0) => window.setTimeout(() => {
  const userId = prefsAccount();
  if (userId) void sweepOldFiles(userId).catch(() => undefined);
  else if (tries < 5) sweepSoon(tries + 1);
}, 4000);
sweepSoon();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/service-worker.js").catch((error: unknown) => {
      console.error("INChat service worker registration failed.", error);
    });
    // Notifications open the installed app, not a browser tab (public/service-worker.js).
    if (onAndroid() && onHomeScreen()) void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: "inchat:app" }));
  });
}

// The page in index.html stops watching: the app has started.
(window as Window & { __inchatStarted?: boolean }).__inchatStarted = true;
document.getElementById("app-stuck")?.remove();
try { sessionStorage.removeItem("inchat-repaired"); } catch { /* not kept */ }

const start = () => ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
// In Telugu the words are there before the first screen, so that nothing changes its language while it is read.
if (getPrefs().language === "te") void loadWords().then(start); else start();
