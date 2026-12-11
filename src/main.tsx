import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./styles.css";
import { applyPrefs } from "./utils/prefs";
import { watchBattery } from "./utils/battery";
import { watchFrames } from "./utils/frames";
import { watchDialogs } from "./utils/ghosts";
import { watchKeyboard, watchTabKey } from "./utils/keyboard";

applyPrefs();
watchDialogs();
watchKeyboard();
watchTabKey();
watchFrames(applyPrefs);
watchBattery(applyPrefs);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/service-worker.js").catch((error: unknown) => {
      console.error("INChat service worker registration failed.", error);
    });
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
