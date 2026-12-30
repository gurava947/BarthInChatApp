// The screens of encrypted chats that open only when asked for: codes to compare, approving a phone, the settings.
import { useEffect, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { useSealingView, type Sealing } from "../../services/sealing";
import type { Chat } from "../../types";
import { Scanner } from "../Form/Scanner";
import { Icon } from "../Icon";
import { MiniFace } from "../Avatar/MiniFace";
import { GradientQr } from "../Form/GradientQr";
import { ConfirmSheet, Sheet } from "./Dialogs";
import { PlainNote, Problem, SealSwitch, useStep } from "./Sealed";

const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");

type Me = { id: string; name: string };
/** Both people see the same sixty digits when nobody stands between them. */
export function SecurityCode({ userId, name, me, chat, onClose }: { userId: string; name: string; me: Me; /** The chat with this person, when it was opened from there. */ chat?: Chat; onClose: () => void }) {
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
  // The sheet has its full height from the first moment: the numbers take the place kept for them.
  const digits = code?.digits ?? Array.from({ length: 12 }, () => "");
  return <Sheet title={t("Security code")} className="sealed-sheet" onClose={onClose}>
    <div className="code-head">
      <span className="code-faces"><MiniFace id={me.id} initials={initialsOf(me.name)} /><Icon name="lock" size={17} /><MiniFace id={userId} initials={initialsOf(name)} /></span>
      <span className={`code-state${code?.verified ? " is-checked" : ""}`} role="status">{code?.verified && <Icon name="check" size={16} />}{!code ? t("One moment…") : code.verified ? t("You have checked {name}.", { name }) : t("Not checked yet")}</span>
      <p className="code-text">{t("Only you and {name} can open the messages, photos and files sent here. INChat cannot.", { name })}</p>
    </div>
    {result === "different" && <p className="sealed-error" role="alert">{t("The codes are not the same. Do not send anything private here.")}</p>}
    <Problem>{error}</Problem>
    <div className="code-card">
      <GradientQr value={code?.qr ?? ""} label={t("Security code")} />
      <div className={`sealed-digits${code ? "" : " is-coming"}`} translate="no">{digits.map((group, place) => <span key={place}>{group}</span>)}</div>
    </div>
    {!code?.verified && <p className="sealed-text">{t("Compare this with the code on {name}'s phone, side by side or on a call. If they are the same, only the two of you can read this chat.", { name })}</p>}
    <div className="tg-sheet-actions">
      <button type="button" disabled={!code} onClick={() => { setResult(""); setScanning(true); }}><Icon name="scan" size={17} /> {t("Scan")}</button>
      {!code?.verified && <button type="button" className="is-primary" disabled={busy || !code} onClick={confirm}>{t("They are the same")}</button>}
    </div>
    {chat && <><SealSwitch chat={chat} onDone={onClose} /><PlainNote chat={chat} /></>}
  </Sheet>;
}
/** In a group each person has a code of their own. */
export function GroupCodes({ chat, me, onClose }: { chat: Chat; me: Me; onClose: () => void }) {
  const [one, setOne] = useState<{ id: string; name: string } | null>(null);
  if (one) return <SecurityCode userId={one.id} name={one.name} me={me} onClose={() => setOne(null)} />;
  return <Sheet title={t("Security code")} className="sealed-sheet" onClose={onClose}>
    <SealSwitch chat={chat} onDone={onClose} />
    <PlainNote chat={chat} />
    <p className="sealed-text">{t("Each person has a code of their own. Choose whose to compare.")}</p>
    {chat.group!.members.filter((member) => member.id !== me.id).map((member) => <button type="button" className="tg-row" key={member.id} onClick={() => setOne(member)}><MiniFace id={member.id} initials={initialsOf(member.name)} className="tg-mini-avatar" /><span>{member.name}</span><Icon name="chevron" size={18} className="setting-chevron" /></button>)}
  </Sheet>;
}

const Pictures = ({ emoji }: { emoji: { symbol: string; name: string }[] }) => <div className="sealed-emoji" translate="no">{emoji.map((one, place) => <span key={place}><b>{one.symbol}</b><small>{one.name}</small></span>)}</div>;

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
          {!asked && <button type="button" className="primary-button" disabled={busy} onClick={() => void go((sealing) => sealing.askApproval())}>{t("Use my other device")}</button>}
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
  const { busy, error, go } = useStep();
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [entering, setEntering] = useState(false);
  if (!view?.me) return null;
  const { state, canRecover } = view.status;
  return <section className="settings-card sealed-settings">
    <header><Icon name="key" /><div><h2>{t("Encrypted chats")}</h2><p>{state === "ready" ? canRecover ? t("Your keys are backed up. Only your recovery key opens the backup.") : t("Make a recovery key, or messages are lost with your last device.") : state === "starting" ? t("One moment…") : state === "broken" ? t("Encrypted chats cannot open in this browser.") : t("This device is not approved yet.")}</p></div></header>
    <p className="sealed-text">{t("INChat cannot read encrypted chats and cannot restore them. Chats still waiting for encryption show an open lock at the top. A new password does not bring messages back; only another device of yours or the recovery key does.")}</p>
    <Problem>{error}</Problem>
    {state === "ready" && <button type="button" className="primary-button" disabled={busy} onClick={() => void go(async (sealing) => { setSaved(false); setKey(await sealing.createRecovery()); })}>{canRecover ? t("Make a new recovery key") : t("Make a recovery key")}</button>}
    {(state === "approve" || state === "replaced") && <button type="button" className="primary-button" onClick={() => setEntering(true)}>{t("Approve this device")}</button>}
    {entering && <EnterDevice onClose={() => setEntering(false)} />}
    {key && <Sheet title={t("Your recovery key")} className="sealed-sheet" question onClose={() => { if (saved) setKey(""); }}>
      <p className="sealed-text">{t("Write it down or keep it in a password manager. It is shown only now, and INChat has no copy.")}</p>
      <code className="sealed-key" translate="no">{key}</code>
      <label className="sealed-check"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> {t("I have saved it")}</label>
      <div className="tg-sheet-actions"><button type="button" onClick={() => void navigator.clipboard?.writeText(key)}>{t("Copy")}</button><button type="button" className="primary-button" disabled={!saved} onClick={() => setKey("")}>{t("Done")}</button></div>
    </Sheet>}
  </section>;
}
