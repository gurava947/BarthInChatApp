// A new message while another page is open, and the question whether this device may show notifications.
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { isPaused, setPrefs, usePrefs } from "../../utils/prefs";
import { onAndroid, onHomeScreen, onIphone, pushState } from "../../utils/push";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";

export type Banner = { key: number; chatId: string; title: string; text: string };

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

/** Slides in like a notification of the phone. It leaves by itself, on the cross, or when it is pushed up. */
export function MessageBanner({ banner, avatarUrl, onOpen, onClose }: { banner: Banner; avatarUrl?: string; onOpen: () => void; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  const from = useRef<number | null>(null);
  const pushedAway = useRef(false);
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => close.current(), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="message-banner" role="status" style={lift ? { translate: `0 ${lift}px`, opacity: 1 + lift / 90 } : undefined}
    onPointerDown={(event) => { from.current = event.clientY; pushedAway.current = false; }}
    onPointerMove={(event) => { if (from.current !== null) setLift(Math.max(-80, Math.min(0, event.clientY - from.current))); }}
    onPointerUp={() => { from.current = null; pushedAway.current = lift < -24; if (pushedAway.current) onClose(); else setLift(0); }}
    onPointerCancel={() => { from.current = null; setLift(0); }}>
    <button type="button" className="message-banner-open" onClick={() => { if (!pushedAway.current) onOpen(); }}>
      <span className="message-banner-face"><Avatar id={banner.chatId} initials={initialsOf(banner.title)} imageUrl={avatarUrl} /><i><Icon name="chat" size={11} /></i></span>
      <span className="message-banner-words"><span><strong>{banner.title}</strong><time>{t("now")}</time></span><small>{banner.text}</small></span>
    </button>
    <button type="button" className="message-banner-close" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={18} /></button>
  </div>;
}

const muteTimes = [["1 hour", 1], ["8 hours", 8], ["1 day", 24], ["Until I turn it on", 0]] as const;

/** Silence for every chat, for a while or for good. */
export function MuteAll() {
  const { notifications } = usePrefs();
  const muted = isPaused(notifications);
  const save = (paused: boolean, hours = 0) => setPrefs({ notifications: { ...notifications, paused, pausedUntil: paused && hours ? new Date(Date.now() + hours * 3_600_000).toISOString() : "" } });
  const until = notifications.pausedUntil ? new Date(notifications.pausedUntil).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
  return <div className="mute-all" role="group" aria-label={t("Mute everything")}>
    <span className="setting-icon"><Icon name={muted ? "mute" : "bell"} size={19} /></span>
    <span className="setting-copy"><strong>{t("Mute everything")}</strong><small>{!muted ? t("No message notifications or sounds. Calls still ring.") : until ? t("Muted until {time}", { time: until }) : t("Muted until you turn it on")}</small></span>
    <div>{muted
      ? <button type="button" className="is-on" onClick={() => save(false)}>{t("Unmute")}</button>
      : muteTimes.map(([label, hours]) => <button type="button" key={label} onClick={() => save(true, hours)}>{t(label)}</button>)}</div>
  </div>;
}

const askAgainAfter = 7 * 86_400_000;
/** "Not now" within the week, or notifications switched off in Settings. */
const answered = (userId: string) => localStorage.getItem(`inchat-notifications-${userId}`) === "false" || Date.now() - Number(localStorage.getItem(`inchat-ask-alerts-${userId}`) ?? 0) < askAgainAfter;
/** What the card will most likely say, known at once: it is there from the start instead of pushing the page down later. */
const likely = (userId: string) => answered(userId) ? "" : onIphone() && !onHomeScreen() ? "install" : "PushManager" in window && "Notification" in window && Notification.permission === "default" ? "off" : "";

/** Asked until it is answered. "Not now" waits a week; switching notifications off in Settings ends the question. */
export function AskForAlerts({ userId, onTurnOn }: { userId: string; onTurnOn: () => Promise<void> }) {
  const [ask, setAsk] = useState<"" | "off" | "install">(() => likely(userId));
  const [busy, setBusy] = useState(false);
  const turnOnRef = useRef(onTurnOn);
  turnOnRef.current = onTurnOn;
  const key = `inchat-ask-alerts-${userId}`;
  useEffect(() => {
    if (answered(userId)) return;
    let active = true;
    void pushState().then((state) => {
      // Already allowed for this device, as in the Android app after its first screen: nothing is left to ask.
      if (active && state !== "install" && "Notification" in window && Notification.permission === "granted") { void turnOnRef.current().catch(() => undefined); return; }
      // "on" with the switch off: the browser is ready but this account has not said yes yet.
      // "Not now" may have been tapped while this was being looked up.
      if (active) setAsk(answered(userId) ? "" : state === "install" ? "install" : state === "off" || state === "on" ? "off" : "");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId]);
  if (!ask) return null;
  const later = () => { localStorage.setItem(key, String(Date.now())); setAsk(""); };
  const turnOn = async () => {
    setBusy(true);
    await onTurnOn().catch(() => undefined);
    // Still here means that the browser said no: the question waits a week too.
    later();
  };
  return <div className="news-card" role="region" aria-label={t("Turn on notifications")}>
    <span className="question-icon" aria-hidden="true"><Icon name="bell" size={22} /></span>
    <span><strong>{t("Turn on notifications")}</strong><small>{ask === "install" ? t("On iPhone: tap Share, choose “Add to Home Screen”, then open INChat from there.") : t("Hear a sound when a message comes, also while INChat is closed.")}</small></span>
    <div>{ask === "install"
      ? <button type="button" onClick={later}>{t("OK")}</button>
      : <><button type="button" disabled={busy} onClick={later}>{t("Not now")}</button><button type="button" className="is-main" disabled={busy} onClick={() => void turnOn()}>{t("Turn on")}</button></>}</div>
  </div>;
}

/** In a browser on Android: the app has its own sound, and the phone lets it run in the background. */
export function GetTheApp() {
  const key = "inchat-get-app";
  const [shown, setShown] = useState(() => onAndroid() && !onHomeScreen() && Date.now() - Number(localStorage.getItem(key) ?? 0) > askAgainAfter);
  if (!shown) return null;
  const later = () => { localStorage.setItem(key, String(Date.now())); setShown(false); };
  return <div className="news-card" role="region" aria-label={t("Get the INChat app")}>
    <img className="news-card-app" src="/icon-192.png" alt="" width={42} height={42} />
    <span><strong>{t("Get the INChat app")}</strong><small>{t("Its own message sound, also with the screen off")}</small></span>
    <div><button type="button" onClick={later}>{t("Not now")}</button><button type="button" className="is-main" onClick={() => { later(); window.location.href = "/get/"; }}>{t("Download")}</button></div>
  </div>;
}
