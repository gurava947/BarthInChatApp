// Settings › My account › Profile look: the profile's background colour, reply icon, birthday and phone number.
import { useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "../Icon";
import { api } from "../../services/api";
import type { User } from "../../types";

export const coverColors = ["#2f8fe0", "#7a5af8", "#d4588a", "#e0793c", "#2f9c86", "#4c9a52", "#c2410c", "#334155"];
export const replyIcons = ["❤️", "⭐", "🔥", "🌸", "⚡", "🎵", "🍀", "🌙", "🎉", "☕"];

/** "12 March" or "12 March 1999"; a birthday may be kept without its year ("--MM-DD"). */
export function birthdayText(birthday: string) {
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(birthday);
  if (!match) return "";
  const year = match[1] === "-" ? 0 : Number(match[1]);
  const date = new Date(year || 2000, Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString([], year ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "long" });
}

export function ProfileLookCard({ user, onSaved }: { user: User; onSaved: () => void }) {
  const [cover, setCover] = useState(user.coverColor ?? "");
  const [icon, setIcon] = useState(user.replyIcon ?? "");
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
    void api.saveProfile(user.id, { coverColor: cover, replyIcon: icon, birthday, phone: phone.trim() })
      .then(() => { setStatus("Saved. Birthday and phone follow your privacy rules."); onSaved(); })
      .catch((cause: unknown) => setStatus(cause instanceof Error ? cause.message : "That could not be saved."))
      .finally(() => setBusy(false));
  };
  return <section className="account-card profile-look">
    <header><Icon name="contrast" /><div><h2>Profile look</h2><p>Background colour, reply icon, birthday and phone number.</p></div></header>
    <form className="account-stack-form" onSubmit={save}>
      <div className="look-preview" style={{ background: cover || undefined }}><span className="look-name">{user.name}</span>{icon && <i aria-hidden="true">{icon}</i>}</div>
      <span className="account-field-top"><span>Profile background</span></span>
      <div className="accent-row" role="group" aria-label="Profile background colour">
        <button type="button" className="is-none" aria-label="No background colour" aria-pressed={!cover} onClick={() => setCover("")}><Icon name="close" size={14} /></button>
        {coverColors.map((color, index) => <button type="button" key={color} aria-label={`Background colour ${index + 1}`} aria-pressed={cover === color} style={{ background: color }} onClick={() => setCover(color)} />)}
      </div>
      <span className="account-field-top"><span>Reply icon</span><small>Behind quotes of your messages</small></span>
      <div className="quick-reactions" role="group" aria-label="Reply icon">
        {["", ...replyIcons].map((choice) => <button type="button" key={choice || "none"} aria-label={choice ? `Reply icon ${choice}` : "No reply icon"} aria-pressed={icon === choice} onClick={() => setIcon(choice)}>{choice || "Off"}</button>)}
      </div>
      <label className="account-field">
        <span className="account-field-top"><span>Birthday</span></span>
        <span className="account-input-wrap"><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setDate(event.target.value)} aria-label="Birthday" /></span>
      </label>
      <label className="look-check"><input type="checkbox" checked={hideYear} onChange={(event) => setHideYear(event.target.checked)} /> Show only the day and month</label>
      <label className="account-field">
        <span className="account-field-top"><span>Phone number</span></span>
        <span className="account-input-wrap"><input type="tel" value={phone} maxLength={24} autoComplete="tel" placeholder="+91 98765 43210" onChange={(event) => setPhone(event.target.value)} aria-label="Phone number" /></span>
        <small className="account-hint">Who sees them: Settings › Privacy and security › Birthday, Phone number.</small>
      </label>
      <button className="account-save is-wide" type="submit" disabled={busy}>Save profile look</button>
      {status && <p className="settings-hint" role="status">{status}</p>}
    </form>
  </section>;
}
