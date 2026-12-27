// What a person sees of end-to-end encryption: the label, the warnings, the security code, and letting a new device in.
import { useEffect, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { sealingNow, useSealingView, type Sealing } from "../../services/sealing";
import type { Chat, Message } from "../../types";
import { Scanner } from "../Form/Scanner";
import { Icon } from "../Icon";
import { GradientQr } from "../Pages/SettingsSections";
import { canUsePasskeys } from "../../services/passkey";
import { ConfirmSheet, Sheet } from "./Dialogs";
import "./sealed.css";

const said = (cause: unknown) => cause instanceof Error ? cause.message : t("That did not work. Try again.");
/** One step at a time, with its short error. */
function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async (work: (sealing: Sealing) => Promise<unknown>) => {
    const sealing = sealingNow();
    if (!sealing || busy) return false;
    setBusy(true);
    setError("");
    try { await work(sealing); return true; } catch (cause) { setError(said(cause)); return false; } finally { setBusy(false); }
  };
  return { busy, error, go };
}
const Problem = ({ children }: { children: string }) => children ? <p className="sealed-error" role="alert">{children}</p> : null;

/** In the place of a message that could not be opened, or under one that could not be checked. */
export function MessageProblem({ message }: { message: Message }) {
  if (!message.problem || message.problem === "restored") return null;
  const words = sealingNow()?.problemWords[message.problem] ?? "Waiting for this message";
  return <span className={`sealed-problem${message.problem === "waiting" ? " is-waiting" : ""}`}><Icon name={message.problem === "waiting" ? "timer" : "warning"} size={15} />{t(words)}</span>;
}

/** Every kind of message in an encrypted chat is sealed, so the chat itself is what decides. */
export const isCoveredChat = (chat: Chat) => chat.sealed?.on === true;
export function SealedLabel({ chat, onOpen }: { chat: Chat; onOpen: () => void }) {
  return isCoveredChat(chat) ? <button type="button" className="sealed-label" aria-label={t("End-to-end encrypted")} title={t("End-to-end encrypted")} onClick={onOpen}><Icon name="lock" size={13} /><span>{t("End-to-end encrypted")}</span></button> : null;
}
export const SealLine = () => <div className="day-divider sealed-line"><span><Icon name="lock" size={12} /> {t("Messages before this point are not end-to-end encrypted")}</span></div>;

/** Above the writing box: why nothing can be sent now, and the way on. */
export function SealedNotice({ chat, onCode }: { chat: Chat; onCode: (userId: string) => void }) {
  const view = useSealingView();
  const { busy, error, go } = useStep();
  const [entering, setEntering] = useState(false);
  const people = chat.group ? chat.group.members.filter((one) => one.id !== view?.me) : [{ id: chat.id, name: chat.name }];
  const ids = people.map((one) => one.id).join();
  const on = chat.sealed?.on === true;
  const ready = view?.status.state === "ready";
  useEffect(() => { if (on && ready) void sealingNow()?.watchPeople(ids.split(",").filter(Boolean)); }, [on, ready, ids, chat.lastMessageAt]);
  const newcomers = useNewcomers(chat, on && ready, ids);
  if (!on || !view) return null;
  if (view.status.state === "approve" || view.status.state === "replaced") return <>
    <div className="sealed-notice" role="status"><Icon name="lock" size={18} /><span><strong>{t("Approve this device")}</strong><small>{t("Then your encrypted messages open here.")}</small></span><button type="button" onClick={() => setEntering(true)}>{t("Continue")}</button></div>
    {entering && <EnterDevice onClose={() => setEntering(false)} />}
  </>;
  const changed = people.find((one) => view.changed[one.id]);
  if (changed) return <div className="sealed-notice is-warning" role="alert">
    <Icon name="warning" size={18} /><span><strong>{t("{name}'s security code changed", { name: changed.name })}</strong><small>{error || t("They may have a new phone, or someone may be pretending. Nothing is sent until you accept.")}</small></span>
    <button type="button" onClick={() => onCode(changed.id)}>{t("Check")}</button>
    <button type="button" disabled={busy} onClick={() => void go((sealing) => sealing.acceptIdentity(changed.id))}>{t("Accept")}</button>
  </div>;
  if (newcomers.people.length) return <div className="sealed-notice is-warning" role="alert">
    <Icon name="group" size={18} /><span><strong>{t("New in this group: {names}", { names: newcomers.people.map((id) => chat.group?.members.find((one) => one.id === id)?.name ?? "?").join(", ") })}</strong><small>{error || t("They can read what is sent from now on, not what came before.")}</small></span>
    <button type="button" disabled={busy} onClick={() => void go((sealing) => sealing.acceptMembers(chat.id)).then((done) => { if (done) newcomers.look(); })}>{t("Accept")}</button>
  </div>;
  return ready ? <KeyReminder /> : null;
}
function useNewcomers(chat: Chat, on: boolean, ids: string) {
  const [people, setPeople] = useState<string[]>([]);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!on || !chat.group || chat.group.kind === "saved") { setPeople([]); return; }
    let live = true;
    void sealingNow()?.newMembers(chat.id).then((found) => { if (live) setPeople(found); }, () => undefined);
    return () => { live = false; };
  }, [on, ids, chat.id, chat.group, turn]);
  return { people, look: () => setTurn((now) => now + 1) };
}

/** Both people see the same sixty digits when nobody stands between them. */
export function SecurityCode({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const [code, setCode] = useState<Awaited<ReturnType<Sealing["codeOf"]>> | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<"" | "same" | "different">("");
  const { busy, error, go } = useStep();
  const read = () => go(async (sealing) => setCode(await sealing.codeOf(userId)));
  useEffect(() => { void read(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirm = () => void go(async (sealing) => { await sealing.verify(userId); setResult("same"); setCode(await sealing.codeOf(userId)); });
  if (scanning) return <Scanner title={t("Scan the code")} hint={t("Point the camera at the code on {name}'s phone.", { name })} onClose={() => setScanning(false)} onFound={(text) => {
    if (!text.startsWith("inchat-code:")) return t("This is not a security code.");
    setScanning(false);
    if (code && text === code.qr) confirm();
    else setResult("different");
  }} />;
  return <Sheet title={t("Security code")} className="sealed-sheet" onClose={onClose}>
    {result === "different" && <p className="sealed-error" role="alert">{t("The codes are not the same. Do not send anything private here.")}</p>}
    {code && <>
      <GradientQr value={code.qr} label={t("Security code")} />
      <div className="sealed-digits" translate="no">{code.digits.map((group, place) => <span key={place}>{group}</span>)}</div>
      <p className="sealed-text">{code.verified ? <><Icon name="check" size={16} /> {t("You have checked {name}.", { name })}</> : t("Compare this with the code on {name}'s phone, side by side or on a call. If they are the same, only the two of you can read this chat.", { name })}</p>
    </>}
    <Problem>{error}</Problem>
    <div className="tg-sheet-actions">
      {code && <button type="button" onClick={() => { setResult(""); setScanning(true); }}><Icon name="scan" size={17} /> {t("Scan")}</button>}
      {code && !code.verified && <button type="button" className="primary-button" disabled={busy} onClick={confirm}>{t("They are the same")}</button>}
    </div>
  </Sheet>;
}
/** In a group each person has a code of their own. */
export function GroupCodes({ chat, me, onClose }: { chat: Chat; me: string; onClose: () => void }) {
  const [one, setOne] = useState<{ id: string; name: string } | null>(null);
  if (one) return <SecurityCode userId={one.id} name={one.name} onClose={() => setOne(null)} />;
  return <Sheet title={t("Security code")} onClose={onClose}>{chat.group!.members.filter((member) => member.id !== me).map((member) => <button type="button" className="tg-row" key={member.id} onClick={() => setOne(member)}><Icon name="lock" size={18} /><span>{member.name}</span></button>)}</Sheet>;
}

const Pictures = ({ emoji }: { emoji: { symbol: string; name: string }[] }) => <div className="sealed-emoji" translate="no">{emoji.map((one, place) => <span key={place}><b>{one.symbol}</b><small>{one.name}</small></span>)}</div>;

const useFinger = () => {
  const [can, setCan] = useState(false);
  useEffect(() => { void canUsePasskeys().then(setCan); }, []);
  return can;
};
/** The two ways to keep the chats when a phone is lost: the fingerprint, set up once, and the recovery key. */
function useKeySetup() {
  const step = useStep();
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const show = (made: string) => { setSaved(false); setKey(made); };
  return {
    ...step,
    withFinger: () => step.go(async (sealing) => show(await sealing.setUpPasskey())),
    withKey: () => step.go(async (sealing) => show(await sealing.createRecovery())),
    sheet: key && <Sheet title={t("Your recovery key")} className="sealed-sheet" question onClose={() => { if (saved) setKey(""); }}>
      <p className="sealed-text">{t("Write it down or keep it in a password manager. It is shown only now, and INChat has no copy.")}</p>
      <code className="sealed-key" translate="no">{key}</code>
      <label className="sealed-check"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> {t("I have saved it")}</label>
      <div className="tg-sheet-actions"><button type="button" onClick={() => void navigator.clipboard?.writeText(key)}>{t("Copy")}</button><button type="button" className="primary-button" disabled={!saved} onClick={() => setKey("")}>{t("Done")}</button></div>
    </Sheet>,
  };
}
const laterName = "inchat-keys-later";
/** Asked in an encrypted chat until it is done: one setup, so that a new phone needs only a fingerprint. */
function KeyReminder() {
  const view = useSealingView();
  const finger = useFinger();
  const setup = useKeySetup();
  const [later, setLater] = useState(() => Number(localStorage.getItem(laterName) ?? 0) > Date.now());
  if (setup.sheet) return setup.sheet;
  if (later || !view || view.status.canRecover) return null;
  return <div className="sealed-notice" role="status"><Icon name={finger ? "fingerprint" : "key"} size={18} /><span><strong>{t("Set up once, keep your chats")}</strong><small>{setup.error || (finger ? t("On a new phone your fingerprint or face opens them.") : t("Make a recovery key, or messages are lost with your last device."))}</small></span>
    <button type="button" disabled={setup.busy} onClick={() => void (finger ? setup.withFinger() : setup.withKey())}>{t("Set up")}</button>
    <button type="button" className="is-quiet" onClick={() => { localStorage.setItem(laterName, String(Date.now() + 3 * 24 * 60 * 60_000)); setLater(true); }}>{t("Later")}</button>
  </div>;
}

/** On the new device: ask another one, use the recovery key, or start over. */
export function EnterDevice({ onClose }: { onClose: () => void }) {
  const view = useSealingView();
  const { busy, error, go } = useStep();
  const [way, setWay] = useState<"" | "key" | "over">("");
  const [key, setKey] = useState("");
  const asked = view?.status.approvals.find((one) => one.mine);
  const ready = view?.status.state === "ready";
  useEffect(() => { if (ready) onClose(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  if (way === "over") return <ConfirmSheet title={t("Start over?")} message={t("Older encrypted messages stay closed for good, and your contacts are told that your security code changed. A password reset cannot bring them back.")} action={t("Start over")} icon="warning" busy={busy}
    onClose={() => setWay("")} onConfirm={() => void go((sealing) => sealing.startOver()).then((done) => { if (done) onClose(); else setWay(""); })} />;
  const finger = view?.status.passkey === true;
  let body: ReactNode;
  if (way === "key") body = <>
    <p className="sealed-text">{t("Enter the recovery key you saved. It is checked on this device and is never sent.")}</p>
    <textarea className="sealed-key-input" autoFocus rows={3} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label={t("Recovery key")} value={key} onChange={(event) => setKey(event.target.value)} />
  </>;
  else if (asked?.emoji && asked.phase === "compare") body = <><p className="sealed-text">{t("Do both devices show these pictures, in this order?")}</p><Pictures emoji={asked.emoji} /></>;
  else if (asked) body = <p className="sealed-text" role="status">{asked.phase === "confirmed" ? t("Now say yes on your other device.") : t("Open INChat on your other device and tap Approve.")}</p>;
  else body = <p className="sealed-text">{t("This device cannot read your encrypted messages yet. Approve it from a device you already use, or with your recovery key.")}</p>;
  return <Sheet title={t("Approve this device")} className="sealed-sheet" onClose={onClose}>
    {body}
    <Problem>{error}</Problem>
    {way === "key" ? <div className="tg-sheet-actions"><button type="button" onClick={() => setWay("")}>{t("Back")}</button><button type="button" className="primary-button" disabled={busy || !key.trim()} onClick={() => void go((sealing) => sealing.useRecovery(key))}>{t("Open")}</button></div>
      : asked?.phase === "compare" ? <div className="tg-sheet-actions"><button type="button" onClick={() => void go((sealing) => sealing.refuseApproval(asked.id))}>{t("No")}</button><button type="button" className="primary-button" disabled={busy} onClick={() => void go((sealing) => sealing.confirmApproval(asked.id))}>{t("Yes, the same")}</button></div>
        : <div className="sealed-ways">
          {!asked && finger && <button type="button" className="primary-button" disabled={busy} onClick={() => void go((sealing) => sealing.usePasskey())}>{t("Use my fingerprint or face")}</button>}
          {!asked && <button type="button" className={finger ? "" : "primary-button"} disabled={busy} onClick={() => void go((sealing) => sealing.askApproval())}>{t("Use my other device")}</button>}
          {view?.status.canRecover && <button type="button" onClick={() => setWay("key")}>{t("Use my recovery key")}</button>}
          <button type="button" className="is-danger" onClick={() => setWay("over")}>{t("I have neither")}</button>
        </div>}
  </Sheet>;
}

/** On a device that is already in: another one asks. It shows wherever the person is in the app. */
export function ApprovalDesk() {
  const view = useSealingView();
  const { busy, error, go } = useStep();
  const asked = view?.status.approvals.find((one) => !one.mine && one.phase !== "done" && one.phase !== "cancelled");
  if (!asked) return null;
  const refuse = () => void go((sealing) => sealing.refuseApproval(asked.id));
  return <Sheet title={t("New device")} className="sealed-sheet" question onClose={refuse}>
    {asked.phase === "asked" ? <p className="sealed-text">{t("A device signed in to your account wants to read your encrypted chats. Say yes only if it is yours and in front of you.")}</p>
      : asked.emoji && asked.phase === "compare" ? <><p className="sealed-text">{t("Do both devices show these pictures, in this order?")}</p><Pictures emoji={asked.emoji} /></>
        : <p className="sealed-text" role="status">{asked.phase === "confirmed" ? t("Now say yes on your other device.") : t("One moment…")}</p>}
    <Problem>{error}</Problem>
    <div className="tg-sheet-actions">
      <button type="button" onClick={refuse}>{t("No")}</button>
      {asked.phase === "asked" && <button type="button" className="primary-button" disabled={busy} onClick={() => void go((sealing) => sealing.acceptApproval(asked.id))}>{t("Approve")}</button>}
      {asked.phase === "compare" && <button type="button" className="primary-button" disabled={busy} onClick={() => void go((sealing) => sealing.confirmApproval(asked.id))}>{t("Yes, the same")}</button>}
    </div>
  </Sheet>;
}

/** Settings › Privacy and security. */
export function EncryptionSettings() {
  const view = useSealingView();
  const finger = useFinger();
  const setup = useKeySetup();
  const [entering, setEntering] = useState(false);
  if (!view?.me) return null;
  const { state, canRecover, passkey } = view.status;
  return <section className="settings-card sealed-settings">
    <header><Icon name="key" /><div><h2>{t("Encrypted chats")}</h2><p>{state === "ready" ? passkey ? t("All set. On a new phone your fingerprint or face opens your chats.") : canRecover ? t("Your keys are backed up. Only your recovery key opens the backup.") : t("Make a recovery key, or messages are lost with your last device.") : state === "starting" ? t("One moment…") : state === "broken" ? t("Encrypted chats cannot open in this browser.") : t("This device is not approved yet.")}</p></div></header>
    <p className="sealed-text">{t("INChat cannot read these chats and cannot restore them. A new password does not bring messages back; only another device of yours, your passkey or the recovery key does.")}</p>
    <Problem>{setup.error}</Problem>
    {state === "ready" && finger && !passkey && <button type="button" className="primary-button" disabled={setup.busy} onClick={() => void setup.withFinger()}>{t("Set up with fingerprint or face")}</button>}
    {state === "ready" && <button type="button" className={finger && !passkey ? "is-second" : "primary-button"} disabled={setup.busy} onClick={() => void setup.withKey()}>{canRecover ? t("Make a new recovery key") : t("Make a recovery key")}</button>}
    {(state === "approve" || state === "replaced") && <button type="button" className="primary-button" onClick={() => setEntering(true)}>{t("Approve this device")}</button>}
    {entering && <EnterDevice onClose={() => setEntering(false)} />}
    {setup.sheet}
  </section>;
}
