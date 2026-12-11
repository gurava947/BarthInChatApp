// The ⋯ menu on someone else's profile: share, copy link, lists, restrict, hide story, block and report.
import { useState } from "react";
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
  const fail = (cause: unknown) => setStatus(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
  const toggle = (key: "closeFriends" | "favorites" | "restricted" | "hideStoryFrom", on: boolean, done: string) => {
    setStatus("");
    toggleInList(viewerId, key, personId, on).then(() => setStatus(done)).catch(fail);
  };
  const row = (icon: IconName, label: string, onClick: () => void, on?: boolean, danger = false) =>
    <button type="button" className={`tg-row${danger ? " is-danger" : ""}`} role={on === undefined ? undefined : "switch"} aria-checked={on} onClick={onClick}>
      <Icon name={icon} size={18} /><span>{label}</span>{on !== undefined && <small>{on ? "On" : "Off"}</small>}
    </button>;
  const inList = (key: "closeFriends" | "favorites" | "restricted" | "hideStoryFrom") => extras[key].includes(personId);

  return <>
    <button className="so-icon profile-options-button" type="button" aria-label={`More options for ${name}`} title="More" onClick={() => { setStatus(""); setOpen(true); }}><Icon name="moreVertical" size={18} /></button>
    {open && <Sheet title={view === "report" ? `Report ${name}` : view === "block" ? `Block ${name}?` : view === "about" ? "About this account" : name} onClose={close}>
      {view === "menu" && <>
        {row("qr", "QR code", () => { close(); onShowQr(); })}
        {row("link", "Copy profile link", () => { void navigator.clipboard?.writeText(profileUrl).then(() => setStatus("Profile link copied."), () => setStatus(profileUrl)); })}
        {onShare && row("share", "Share this profile", () => { close(); onShare(); })}
        {row("contacts", "About this account", () => setView("about"))}
        {row("user", "Close friends", () => toggle("closeFriends", !inList("closeFriends"), inList("closeFriends") ? `${name} was removed from close friends.` : `${name} was added to close friends.`), inList("closeFriends"))}
        {row("bookmark", "Favorites", () => toggle("favorites", !inList("favorites"), inList("favorites") ? "Removed from favorites." : "Added to favorites. Their posts show first."), inList("favorites"))}
        {row("eye", "Hide my story", () => toggle("hideStoryFrom", !inList("hideStoryFrom"), inList("hideStoryFrom") ? `${name} can see your stories again.` : `${name} will not see your stories.`), inList("hideStoryFrom"))}
        {row("block", "Restrict", () => toggle("restricted", !inList("restricted"), inList("restricted") ? `${name} is no longer restricted.` : `${name}'s comments are now hidden from you.`), inList("restricted"))}
        {connected && row("block", "Block", () => setView("block"), undefined, true)}
        {connected && row("report", "Report", () => setView("report"), undefined, true)}
      </>}
      {view === "about" && <p className="tg-sheet-text"><strong>{name}</strong>{username && <><br />@{username}</>}<br />{connected ? "You are connected on INChat." : "You are not connected yet."}</p>}
      {view === "report" && reasons.map((reason) => <button type="button" className="tg-row" key={reason} onClick={() => { setView("menu"); setStatus(""); api.report(viewerId, personId, reason, "").then(() => setStatus("Thanks for reporting. We'll review it.")).catch(fail); }}><span>{reason}</span></button>)}
      {view === "block" && <>
        <p className="tg-sheet-text">{name} will not be able to message or call you. You can unblock them in Settings › Privacy and security.</p>
        <div className="tg-sheet-actions"><button type="button" onClick={() => setView("menu")}>Cancel</button><button type="button" className="is-danger" onClick={() => { setView("menu"); setStatus(""); api.setBlocked(viewerId, personId, true).then(() => setStatus(`${name} is blocked.`)).catch(fail); }}>Block</button></div>
      </>}
      {status && <p className="tg-hint" role="status">{status}</p>}
    </Sheet>}
  </>;
}
