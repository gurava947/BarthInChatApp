import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./index.css";
import "./polish.css";
import "./features.css";
// Shared page styles (live location bar, cards) are used outside the lazy pages too.
import "./components/Pages/Features.css";
// The feed-style pages, last so they win over the earlier styles.
import "./social.css";
// The theme colours, messages, dialogs and motion.
import "./theme/app.css";
import "./theme/share.css";
import "./theme/studio.css";
import { applyPrefs } from "./utils/prefs";
import { watchDialogs } from "./utils/ghosts";

applyPrefs();
watchDialogs();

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
