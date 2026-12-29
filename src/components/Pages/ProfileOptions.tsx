// The ⋯ menu on someone else's profile: share, copy link, lists, restrict, hide story, block and report.
import { useState } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import type { IconName } from "../../types";
import { api } from "../../services/api";
import { toggleInList, useExtras } from "../../services/extras";
import { Sheet } from "../Chats/Dialogs";

const reasons = ["Spam", "Scam or fraud", "Violence", "Personal data", "I don't like it", "Other"];

export function ProfileOptions({ viewerId, personId, name, profileUrl, connected, username = "", onShowQr, onShare }: {
  viewerId: string;
  personId: string;
  name: string;
  profileUrl: string;
  connected: boolean;
  username?: string;
  onShowQr: () => void;
  onShare?: () => void;
}) {
  const extras = useExtras();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"menu" | "report" | "block" | "about">("menu");
  const [status, setStatus] = useState("");
  const close = () => { setOpen(false); setView("menu"); };
  const fail = (cause: unknown) => setStatus(cause instanceof Error ? cause.message : t("Something went wrong. Try again."));
  const toggle = (key: "closeFriends" | "favorites" | "restricted" | "hideStoryFrom", on: boolean, done: string) => {
    setStatus("");
    toggleInList(viewerId, key, personId, on).then(() => setStatus(done)).catch(fail);
  };
  const row = (icon: IconName, label: string, onClick: () => void, on?: boolean, danger = false) =>
    <button type="button" className={`tg-row${danger ? " is-danger" : ""}`} role={on === undefined ? undefined : "switch"} aria-checked={on} onClick={onClick}>
      <Icon name={icon} size={18} /><span>{label}</span>{on !== undefined && <small>{on ? t("On") : t("Off")}</small>}
    </button>;
  const inList = (key: "closeFriends" | "favorites" | "restricted" | "hideStoryFrom") => extras[key].includes(personId);

  return <>
    <button className="so-icon profile-options-button" type="button" aria-label={t("More options for {name}", { name })} title={t("More")} onClick={() => { setStatus(""); setOpen(true); }}><Icon name="moreVertical" size={18} /></button>
    {open && <Sheet title={view === "report" ? t("Report {name}", { name }) : view === "block" ? t("Block {name}?", { name }) : view === "about" ? t("About this account") : name} onClose={close}>
      {view === "menu" && <>
        {row("qr", t("QR code"), () => { close(); onShowQr(); })}
        {row("link", t("Copy profile link"), () => { void navigator.clipboard?.writeText(profileUrl).then(() => setStatus(t("Profile link copied.")), () => setStatus(profileUrl)); })}
        {onShare && row("share", t("Share this profile"), () => { close(); onShare(); })}
        {row("contacts", t("About this account"), () => setView("about"))}
        {row("user", t("Close friends"), () => toggle("closeFriends", !inList("closeFriends"), inList("closeFriends") ? t("{name} was removed from close friends.", { name }) : t("{name} was added to close friends.", { name })), inList("closeFriends"))}
        {row("bookmark", t("Favorites"), () => toggle("favorites", !inList("favorites"), inList("favorites") ? t("Removed from favorites.") : t("Added to favorites. Their posts show first.")), inList("favorites"))}
        {row("eye", t("Hide my story"), () => toggle("hideStoryFrom", !inList("hideStoryFrom"), inList("hideStoryFrom") ? t("{name} can see your stories again.", { name }) : t("{name} will not see your stories.", { name })), inList("hideStoryFrom"))}
        {row("block", t("Restrict"), () => toggle("restricted", !inList("restricted"), inList("restricted") ? t("{name} is no longer restricted.", { name }) : t("{name}'s comments are now hidden from you.", { name })), inList("restricted"))}
        {connected && row("block", t("Block"), () => setView("block"), undefined, true)}
        {connected && row("report", t("Report"), () => setView("report"), undefined, true)}
      </>}
      {view === "about" && <p className="tg-sheet-text"><strong>{name}</strong>{username && <><br />@{username}</>}<br />{connected ? t("You are connected on INChat.") : t("You are not connected yet.")}</p>}
      {view === "report" && reasons.map((reason) => <button type="button" className="tg-row" key={reason} onClick={() => { setView("menu"); setStatus(""); api.report(viewerId, personId, reason, "").then(() => setStatus(t("Thanks for reporting. We'll review it."))).catch(fail); }}><span>{t(reason)}</span></button>)}
      {view === "block" && <>
        <p className="tg-sheet-text">{t("{name} will not be able to message or call you. You can unblock them in Settings › Privacy and security.", { name })}</p>
        <div className="tg-sheet-actions"><button type="button" onClick={() => setView("menu")}>{t("Cancel")}</button><button type="button" className="is-danger" onClick={() => { setView("menu"); setStatus(""); api.setBlocked(viewerId, personId, true).then(() => setStatus(t("{name} is blocked.", { name }))).catch(fail); }}>{t("Block")}</button></div>
      </>}
      {status && <p className="tg-hint" role="status">{status}</p>}
    </Sheet>}
  </>;
}
