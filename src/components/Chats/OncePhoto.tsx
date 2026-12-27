// A photo that can be opened one time. The chat has only this button; the Android app shows the photo itself, on a screen that
// cannot be captured (utils/once.ts).
import { useRef, useState } from "react";
import { Icon } from "../Icon";
import { api } from "../../services/api";
import { onceLink, onceWay } from "../../utils/once";
import { shortText } from "../../utils/shortText";
import type { Message } from "../../types";

export function OncePhoto({ message, me, opened }: { message: Message; me: string; opened: boolean }) {
  const [seen, setSeen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [getApp, setGetApp] = useState(false);
  /** The photo is ready, but the browser wants another tap before it lets this page open an app. */
  const [ready, setReady] = useState("");
  const opening = useRef(false);
  const mine = message.author === "me";
  const over = (opened || seen) && !ready;
  const show = (link: string) => { setReady(""); setSeen(true); window.location.href = link; };
  const open = async () => {
    if (ready) return show(ready);
    if (getApp) { window.location.href = "/get/"; return; }
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    setNote("");
    try {
      // Asked first: a photo that cannot be shown here stays unopened.
      const way = await onceWay();
      if (way === "get") { setGetApp(true); setNote("Tap to get the newest INChat app"); }
      else if (!way) setNote("Open it in the INChat Android app");
      else {
        const link = onceLink(me, await api.passOnce(me, message.id));
        if (navigator.userActivation?.isActive === false) setReady(link);
        else show(link);
      }
    } catch (cause) { setNote(shortText(cause instanceof Error ? cause.message : "The photo could not be opened.")); }
    opening.current = false;
    setBusy(false);
  };
  const label = over ? "Opened" : mine ? "Photo" : busy ? "Opening…" : ready ? "Tap to see it now" : "View photo";
  return <button type="button" className={`once-photo${over ? " is-over" : ""}`} disabled={mine || over || busy} onClick={() => void open()}>
    <span className="once-mark" aria-hidden="true">{over ? <Icon name="check" size={14} /> : "1"}</span>
    <span><strong>{label}</strong><small>{note || (over ? "View once photo" : mine ? "Can be viewed once" : "Opens one time")}</small></span>
  </button>;
}
