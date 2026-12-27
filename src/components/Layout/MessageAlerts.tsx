// A new message while another page is open, and the question whether this device may show notifications.
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { pushState } from "../../utils/push";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";

export type Banner = { key: number; chatId: string; senderId: string; title: string; text: string };

const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

export function MessageBanner({ banner, avatarUrl, onOpen, onClose }: { banner: Banner; avatarUrl?: string; onOpen: () => void; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const timer = window.setTimeout(() => close.current(), 5000);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="message-banner" role="status">
    <button type="button" className="message-banner-open" onClick={onOpen}>
      <Avatar id={banner.chatId} initials={initialsOf(banner.title)} imageUrl={avatarUrl} />
      <span><strong>{banner.title}</strong><small>{banner.text}</small></span>
    </button>
    <button type="button" className="message-banner-close" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={18} /></button>
  </div>;
}

const askAgainAfter = 7 * 86_400_000;

/** Asked until it is answered. "Not now" waits a week; switching notifications off in Settings ends the question. */
export function AskForAlerts({ userId, onTurnOn }: { userId: string; onTurnOn: () => Promise<void> }) {
  const [ask, setAsk] = useState<"" | "off" | "install">("");
  const [busy, setBusy] = useState(false);
  const key = `inchat-ask-alerts-${userId}`;
  useEffect(() => {
    if (localStorage.getItem(`inchat-notifications-${userId}`) === "false" || Date.now() - Number(localStorage.getItem(key) ?? 0) < askAgainAfter) return;
    let active = true;
    void pushState().then((state) => {
      // "on" with the switch off: the browser is ready but this account has not said yes yet.
      if (active) setAsk(state === "install" ? "install" : state === "off" || state === "on" ? "off" : "");
    }).catch(() => undefined);
    return () => { active = false; };
  }, [key, userId]);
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
