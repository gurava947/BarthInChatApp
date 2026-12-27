// Settings › My account › Chat automation: an away message that INChat sends for you, always or on a schedule.
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "../Icon";
import { Toggle, TryAgain } from "./SettingsSections";
import { api } from "../../services/api";
import type { Automation } from "../../types";

const modes: { id: Automation["mode"]; label: string }[] = [
  { id: "always", label: "Always" },
  { id: "daily", label: "Daily hours" },
  { id: "period", label: "Between dates" },
];
const startMessage = "I am away right now. I will reply as soon as I can.";
const pad = (value: number) => String(value).padStart(2, "0");
/** A saved moment as the value of a date and time field, in this device's time. */
const toField = (iso: string) => {
  if (!iso) return "";
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
const fromField = (value: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : "";

type Draft = Pick<Automation, "enabled" | "message" | "mode" | "from" | "to" | "startsAt" | "endsAt">;
const draftOf = (saved: Automation): Draft => ({ enabled: saved.enabled, message: saved.message, mode: saved.mode, from: saved.from || "22:00", to: saved.to || "07:00", startsAt: saved.startsAt, endsAt: saved.endsAt });
/** What is sent: the fields the chosen schedule does not use stay out, so a change in them is not a change. */
const significant = (draft: Draft) => JSON.stringify({ e: draft.enabled, m: draft.message.trim(), k: draft.mode, ...(draft.mode === "daily" ? { f: draft.from, t: draft.to } : {}), ...(draft.mode === "period" ? { s: draft.startsAt, n: draft.endsAt } : {}) });

export function AutomationCard() {
  const [saved, setSaved] = useState<Automation | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setProblem("");
    void api.automation().then((answer) => { if (live) { setSaved(answer); setDraft(draftOf(answer)); } })
      .catch((cause: unknown) => { if (live) setProblem(cause instanceof Error ? cause.message : "This could not be loaded."); });
    return () => { live = false; };
  }, [tries]);
  if (!saved || !draft) return <section className="account-card automation-card"><header><Icon name="reply" /><div><h2>Chat automation</h2>{!problem && <p role="status">Loading…</p>}</div></header>{problem && <TryAgain problem={problem} onAgain={() => setTries(tries + 1)} />}</section>;
  const change = (part: Partial<Draft>) => { setDraft({ ...draft, ...part }); setStatus(""); };
  const changed = significant(draft) !== significant(draftOf(saved));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    void api.saveAutomation({
      enabled: draft.enabled, message: draft.message, mode: draft.mode,
      ...(draft.mode === "daily" ? { from: draft.from, to: draft.to, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
      ...(draft.mode === "period" ? { startsAt: draft.startsAt, endsAt: draft.endsAt } : {}),
    }).then((answer) => { setSaved(answer); setDraft(draftOf(answer)); setStatus(answer.enabled ? "Saved. The away message is on." : "Saved. The away message is off."); })
      .catch((cause: unknown) => setStatus(cause instanceof Error ? cause.message : "That could not be saved."))
      .finally(() => setBusy(false));
  };
  const state = !saved.enabled ? "Off" : saved.due ? "Answering now" : "On, waiting for its time";
  return <section className="account-card automation-card">
    <header><Icon name="reply" /><div><h2>Chat automation</h2><p>INChat answers for you with an away message while you are not around.</p></div></header>
    <form className="account-stack-form" onSubmit={submit}>
      <div className="automation-switch">
        <span><strong>Away message</strong><small role="status">{state}</small></span>
        <Toggle checked={draft.enabled} label="Away message" onClick={() => change({ enabled: !draft.enabled, ...(!draft.enabled && !draft.message.trim() ? { message: startMessage } : {}) })} />
      </div>
      <label className="account-field">
        <span className="account-field-top"><span>Message</span><small>{draft.message.length}/{saved.limit}</small></span>
        <span className="account-input-wrap"><textarea rows={3} value={draft.message} maxLength={saved.limit} placeholder={startMessage} aria-label="Away message text" onChange={(event) => change({ message: event.target.value })} /></span>
      </label>
      <span className="account-field-top"><span>When</span></span>
      <div className="seg-tabs" role="tablist" aria-label="When to answer">
        {modes.map(({ id, label }) => <button type="button" key={id} role="tab" aria-selected={draft.mode === id} onClick={() => change({ mode: id })}>{label}</button>)}
      </div>
      {draft.mode === "daily" && <div className="automation-times">
        <label className="account-field"><span className="account-field-top"><span>From</span></span><span className="account-input-wrap"><input type="time" value={draft.from} aria-label="From time" onChange={(event) => change({ from: event.target.value })} /></span></label>
        <label className="account-field"><span className="account-field-top"><span>To</span></span><span className="account-input-wrap"><input type="time" value={draft.to} aria-label="To time" onChange={(event) => change({ to: event.target.value })} /></span></label>
      </div>}
      {draft.mode === "period" && <div className="automation-times">
        <label className="account-field"><span className="account-field-top"><span>From</span></span><span className="account-input-wrap"><input type="datetime-local" value={toField(draft.startsAt)} aria-label="From date and time" onChange={(event) => change({ startsAt: fromField(event.target.value) })} /></span></label>
        <label className="account-field"><span className="account-field-top"><span>Until</span></span><span className="account-input-wrap"><input type="datetime-local" value={toField(draft.endsAt)} aria-label="Until date and time" onChange={(event) => change({ endsAt: fromField(event.target.value) })} /></span></label>
      </div>}
      <small className="account-hint">Each person gets one reply every 24 hours. It shows as an automatic reply and works in private chats only.</small>
      <button className="account-save is-wide" type="submit" disabled={busy || !changed}>Save automation</button>
      {changed && <p className="settings-hint">Not saved yet.</p>}
      {status && <p className="settings-hint" role="status">{status}</p>}
    </form>
  </section>;
}
