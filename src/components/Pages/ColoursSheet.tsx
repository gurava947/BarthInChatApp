// Colours of one's own profile and name: 16 profile colours (8 of them gradients), 21 name colours, and the icons that go with them.
import { useState } from "react";
import { t } from "../../i18n";
import { Avatar } from "../Avatar/Avatar";
import { Sheet } from "../Chats/Dialogs";
import { Icon } from "../Icon";
import { api } from "../../services/api";
import { getPrefs, nameColors, setPrefs } from "../../utils/prefs";
import { coverVars, iconList, iconPacks, lookPaint, nameLooks, nameDuo, nameVars, profileColors, readCover, replyIcons, writeCover } from "../../utils/looks";
import type { User } from "../../types";

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

function Switch({ label, hint, checked, onClick }: { label: string; hint: string; checked: boolean; onClick: () => void }) {
  return <div className="so-setting colours-switch" onClick={onClick}>
    <span><strong>{label}</strong><small>{hint}</small></span>
    <button type="button" className={`toggle${checked ? " checked" : ""}`} role="switch" aria-checked={checked} aria-label={label} onClick={(event) => { event.stopPropagation(); onClick(); }}><span /></button>
  </div>;
}

/** One icon, or a pack of four, to put around something. */
function IconChoice({ value, onChange }: { value: string; onChange: (icons: string) => void }) {
  return <div className="colours-packs" role="group" aria-label={t("Icon packs")}>
    <div className="quick-reactions" role="group" aria-label={t("One icon")}>{replyIcons.map((icon) => <button type="button" key={icon} aria-label={t("Icon {icon}", { icon })} aria-pressed={value === icon} onClick={() => onChange(icon)}>{icon}</button>)}</div>
    <div className="quick-reactions is-packs" role="group" aria-label={t("Packs")}>{iconPacks.map((pack) => <button type="button" key={pack.name} aria-label={t("{name} pack", { name: t(pack.name) })} title={t(pack.name)} aria-pressed={value === pack.icons} onClick={() => onChange(pack.icons)}>{pack.icons}</button>)}</div>
  </div>;
}

export type Chosen = { coverColor: string; nameColor: string; replyIcon: string };

export function ColoursSheet({ user, avatarUrl = "", start = "profile", onClose, onSaved, onUser }: {
  user: User;
  avatarUrl?: string;
  start?: "profile" | "name";
  onClose: () => void;
  onSaved: (chosen: Chosen) => void;
  /** The signed-in user with the new look, so the chats wear it without signing in again. */
  onUser?: (user: User) => void;
}) {
  const [tab, setTab] = useState(start);
  const cover = readCover(user.coverColor);
  const [colour, setColour] = useState(cover.colour);
  /** The icons over the profile colour and the icons around quotes are chosen apart. */
  const [profileIcons, setProfileIcons] = useState(cover.icons);
  const [name, setName] = useState(getPrefs().nameColor || user.nameColor || nameColors[0]);
  const [reply, setReply] = useState(user.replyIcon ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const icons = iconList(reply);
  const coverIcons = iconList(profileIcons);

  const save = () => {
    setBusy(true);
    setError("");
    const chosen = { coverColor: writeCover(colour, profileIcons), nameColor: name, replyIcon: reply };
    api.saveProfile(user.id, chosen).then(() => {
      setPrefs({ nameColor: name });
      onUser?.({ ...user, ...chosen });
      onSaved(chosen);
      onClose();
    }, (cause: unknown) => { setError(cause instanceof Error ? cause.message : t("That could not be saved.")); setBusy(false); });
  };

  return <Sheet title={t("Colours")} className="colours-sheet" onClose={onClose}>
    <div className="look-tabs" role="tablist" aria-label={t("What to colour")}>{([["profile", "Profile"], ["name", "Name"]] as const).map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{t(label)}</button>)}</div>
    {tab === "profile" ? <>
      <div className={`colours-profile${colour ? " has-cover" : ""}`} style={coverVars(colour)} aria-label={t("Preview of your profile")}>
        {coverIcons.length > 0 && <span className="cover-icons" aria-hidden="true">{coverIcons.map((icon, index) => <i key={index}>{icon}</i>)}</span>}
        <span className="colours-ring"><Avatar id={user.id} initials={initials(user.name)} imageUrl={avatarUrl} /></span>
        <strong>{user.name}</strong>
      </div>
      <div className="accent-row colours-swatches" role="group" aria-label={t("Profile colours")}>
        {profileColors.map((value, index) => <button type="button" key={value} aria-label={t("Colour {number}", { number: index + 1 })} aria-pressed={colour === value} style={{ background: lookPaint(value) }} onClick={() => setColour(value)} />)}
      </div>
      <button type="button" className="colours-reset" disabled={!colour && !coverIcons.length} onClick={() => { setColour(""); setProfileIcons(""); }}><Icon name="refresh" size={17} />{t("Reset profile colour")}</button>
      <Switch label={t("Add icons to profile")} hint={t("Your icons float over the top of your profile")} checked={coverIcons.length > 0} onClick={() => { if (coverIcons.length) setProfileIcons(""); else { setProfileIcons(iconPacks[0].icons); if (!colour) setColour(profileColors[0]); } }} />
      {coverIcons.length > 0 && <IconChoice value={profileIcons} onChange={setProfileIcons} />}
    </> : <>
      <div className="colours-quote" aria-label={t("Preview of a reply to you")} data-duo={nameDuo(name)} style={nameVars(name)}>
        <span className="colours-quote-bar" />
        <strong>{user.name}</strong>
        <span>{t("Which day works for you?")}</span>
        <em><b>inchat.app</b>{t("Come and see what is new")}</em>
        {icons.map((icon, index) => <i className="reply-icon" data-at={index} key={index} aria-hidden="true">{icon}</i>)}
      </div>
      <div className="accent-row colours-swatches" role="group" aria-label={t("Name colours")}>
        {nameLooks.map((value, index) => <button type="button" key={value} aria-label={t("Colour {number}", { number: index + 1 })} aria-pressed={name === value} style={{ background: lookPaint(value) }} onClick={() => setName(value)} />)}
      </div>
      <button type="button" className="colours-reset" disabled={name === nameColors[0]} onClick={() => setName(nameColors[0])}><Icon name="refresh" size={17} />{t("Reset name colour")}</button>
      <Switch label={t("Add icons to replies")} hint={t("Icons around quotes of your messages")} checked={icons.length > 0} onClick={() => setReply(icons.length ? "" : iconPacks[0].icons)} />
      {icons.length > 0 && <IconChoice value={reply} onChange={setReply} />}
    </>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    <div className="tg-sheet-actions"><button type="button" disabled={busy} onClick={onClose}>{t("Cancel")}</button><button type="button" className="is-primary" disabled={busy} aria-busy={busy} onClick={save}>{busy ? t("Saving…") : t("Save")}</button></div>
  </Sheet>;
}
