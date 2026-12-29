// Settings › My account › Profile look: the profile's background colour, reply icon, birthday and phone number.
import { useState } from "react";
import { t } from "../../i18n";
import type { FormEvent } from "react";
import { Icon } from "../Icon";
import { api } from "../../services/api";
import { lookPaint, profileColors, readCover, replyIcons, writeCover } from "../../utils/looks";
import { ColoursSheet } from "./ColoursSheet";
import { dateText } from "../../utils/listTime";
import { getPrefs } from "../../utils/prefs";
import type { User } from "../../types";

/** The profile colours shown in the card itself; all of them are in the Colours sheet. */
const coverColors = profileColors.slice(0, 8);

/** "12 March" or "12 March 1999"; a birthday may be kept without its year ("--MM-DD"). */
export function birthdayText(birthday: string) {
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(birthday);
  if (!match) return "";
  const year = match[1] === "-" ? 0 : Number(match[1]);
  const date = new Date(year || 2000, Number(match[2]) - 1, Number(match[3]));
  return dateText(date, year ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "long" }, getPrefs().language);
}

export function ProfileLookCard({ user, avatarUrl = "", onSaved, onUser }: { user: User; avatarUrl?: string; onSaved: () => void; onUser?: (user: User) => void }) {
  const first = readCover(user.coverColor);
  const [cover, setCover] = useState(first.colour);
  /** The icons the profile shows over its colour: kept with the colour. */
  const [coverIcons, setCoverIcons] = useState(first.icons);
  const [icon, setIcon] = useState(user.replyIcon ?? "");
  const [colours, setColours] = useState(false);
  const saved = user.birthday ?? "";
  const [date, setDate] = useState(saved.startsWith("--") ? `2000${saved.slice(1)}` : saved);
  const [hideYear, setHideYear] = useState(saved.startsWith("--"));
  const [phone, setPhone] = useState(user.phone ?? "");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const save = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    const birthday = date ? hideYear ? `--${date.slice(5)}` : date : "";
    void api.saveProfile(user.id, { coverColor: writeCover(cover, coverIcons), replyIcon: icon, birthday, phone: phone.trim() })
      .then(() => { setStatus(t("Saved. Birthday and phone follow your privacy rules.")); onUser?.({ ...user, coverColor: writeCover(cover, coverIcons), replyIcon: icon }); onSaved(); })
      .catch((cause: unknown) => setStatus(cause instanceof Error ? cause.message : t("That could not be saved.")))
      .finally(() => setBusy(false));
  };
  return <section className="account-card profile-look">
    <header><Icon name="contrast" /><div><h2>{t("Profile look")}</h2><p>{t("Background colour, reply icon, birthday and phone number.")}</p></div></header>
    <form className="account-stack-form" onSubmit={save}>
      <div className={`look-preview${cover ? " has-cover" : ""}`} style={{ background: cover ? lookPaint(cover) : undefined }}><span className="look-name">{user.name}</span>{icon && <i aria-hidden="true">{icon}</i>}</div>
      <span className="account-field-top"><span>{t("Profile background")}</span></span>
      <div className="accent-row" role="group" aria-label={t("Profile background colour")}>
        <button type="button" className="is-none" aria-label={t("No background colour")} aria-pressed={!cover} onClick={() => setCover("")}><Icon name="close" size={14} /></button>
        {coverColors.map((color, index) => <button type="button" key={color} aria-label={t("Background colour {number}", { number: index + 1 })} aria-pressed={cover === color} style={{ background: color }} onClick={() => setCover(color)} />)}
      </div>
      <button type="button" className="colours-open" onClick={() => setColours(true)}><Icon name="palette" size={17} />{t("All colours and icons")}</button>
      <span className="account-field-top"><span>{t("Reply icon")}</span><small>{t("Behind quotes of your messages")}</small></span>
      <div className="quick-reactions" role="group" aria-label={t("Reply icon")}>
        {["", ...replyIcons].map((choice) => <button type="button" key={choice || "none"} aria-label={choice ? t("Reply icon {icon}", { icon: choice }) : t("No reply icon")} aria-pressed={icon === choice} onClick={() => setIcon(choice)}>{choice || t("Off")}</button>)}
      </div>
      <label className="account-field">
        <span className="account-field-top"><span>{t("Birthday")}</span></span>
        <span className="account-input-wrap"><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setDate(event.target.value)} aria-label={t("Birthday")} /></span>
      </label>
      <label className="look-check"><input type="checkbox" checked={hideYear} onChange={(event) => setHideYear(event.target.checked)} /> {t("Show only the day and month")}</label>
      <label className="account-field">
        <span className="account-field-top"><span>{t("Phone number")}</span></span>
        <span className="account-input-wrap"><input type="tel" value={phone} maxLength={24} autoComplete="tel" placeholder="+91 98765 43210" onChange={(event) => setPhone(event.target.value)} aria-label={t("Phone number")} /></span>
        <small className="account-hint">{t("Who sees them: Settings › Privacy and security › Birthday, Phone number.")}</small>
      </label>
      <button className="account-save is-wide" type="submit" disabled={busy}>{t("Save profile look")}</button>
      {status && <p className="settings-hint" role="status">{status}</p>}
    </form>
    {colours && <ColoursSheet user={{ ...user, coverColor: writeCover(cover, coverIcons), replyIcon: icon }} avatarUrl={avatarUrl} start="profile" onClose={() => setColours(false)} onSaved={(chosen) => { const next = readCover(chosen.coverColor); setCover(next.colour); setCoverIcons(next.icons); setIcon(chosen.replyIcon); onSaved(); }} onUser={onUser} />}
  </section>;
}
