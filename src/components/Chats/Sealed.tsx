// What a person sees of end-to-end encryption: the label, the warnings, the security code, and letting a new device in.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { loadSealing, sealingNow, useSealingView, type Sealing } from "../../services/sealing";
import type { Chat, Message } from "../../types";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "./Dialogs";
import { part } from "../../utils/part";
import { lockTap, maySwitch, waitsForOthers } from "../../utils/sealLock";
import { plainBefore } from "../../utils/timeline";
import "./sealed.css";

const EnterDevice = part(() => import("./SealedSheets").then((file) => file.EnterDevice));

export const said = (cause: unknown) => cause instanceof Error ? cause.message : t("That did not work. Try again.");
/** One step at a time, with its short error. */
export function useStep() {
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
export const Problem = ({ children }: { children: string }) => children ? <p className="sealed-error" role="alert">{children}</p> : null;

/** In the place of a message that could not be opened, or under one that could not be checked. */
export function MessageProblem({ message }: { message: Message }) {
  if (!message.problem || message.problem === "restored") return null;
  const words = sealingNow()?.problemWords[message.problem] ?? "Waiting for this message";
  return <span className={`sealed-problem${message.problem === "waiting" ? " is-waiting" : ""}`}><Icon name={message.problem === "waiting" ? "timer" : "warning"} size={15} />{t(words)}</span>;
}

/** Every kind of message in an encrypted chat is sealed, so the chat itself is what decides. */
export const isCoveredChat = (chat: Chat) => chat.sealed?.on === true;
/** The one place in a chat with the words (sealPlace says where). It opens the security code. */
export const SealMark = ({ onOpen }: { onOpen: () => void }) => <div className="seal-place"><button type="button" className="seal-mark" onClick={onOpen}><Icon name="lock" size={12} />{t("End-to-end encryption on")}</button></div>;
/** On the page of the code: the server could read a part of this chat. */
export const PlainNote = ({ chat }: { chat: Chat }) => plainBefore(chat.sealed) ? <p className="sealed-text is-quiet">{t("Messages sent while it was off are not encrypted.")}</p> : null;
/**
 * The small lock in the top bar turns encryption on and off. Open: one tap turns it on. Closed: a tap opens a small box with
 * the switch and the way to the security code. Encryption also needs no yes from anyone: when everyone in a chat has keys,
 * it turns on as soon as the chat is open, before a first message, and until that is known nothing is shown. Nothing either
 * where the server has no encryption.
 */
export function SealedLock({ chat, onOpen }: { chat: Chat; onOpen: () => void }) {
  const [box, setBox] = useState(false);
  const [busy, setBusy] = useState(false);
  const [no, setNo] = useState<{ code: string; words: string } | null>(null);
  const [entering, setEntering] = useState(false);
  const [refused, setRefused] = useState(false);
  const view = useSealingView();
  const on = isCoveredChat(chat);
  const off = chat.sealed?.off === true;
  const possible = chat.sealed?.on === false && chat.sealed.ready && !off;
  useEffect(() => {
    if (!possible) return;
    let live = true;
    setRefused(false);
    void loadSealing().then((sealing) => sealing.willSeal(chat.id)).catch(() => false).then((on) => { if (live) setRefused(!on); });
    return () => { live = false; };
  }, [possible, chat.id, view?.me, view?.status.state]);
  // It turned on or off, here or on the other side: what the box said is over.
  useEffect(() => { setBox(false); setNo(null); }, [on]);
  if (!chat.sealed || (possible && !refused && !busy)) return null;
  const tap = async () => {
    if (busy) return;
    if (lockTap(chat, view?.me ?? "") === "box") { setBox(true); return; }
    setBusy(true);
    setNo(null);
    // Somebody was not there yet when this chat was last read: the box says so at once, and they are asked for once more.
    if (!chat.sealed!.ready && !off) { setNo({ code: "no-devices", words: "" }); setBox(true); }
    try {
      const sealing = await loadSealing();
      await sealing.turnOn(chat.id);
      if (sealing.isSealedChat(chat.id)) setBox(false);
      else { setNo({ code: "", words: t("That did not work. Try again.") }); setBox(true); }
    } catch (cause) {
      setNo({ code: (cause as { code?: string }).code ?? "", words: said(cause) });
      setBox(true);
    } finally { setBusy(false); }
  };
  const title = on ? t("Encryption") : off ? t("Encryption is off") : t("Not encrypted yet");
  const waits = waitsForOthers(chat, no?.code ?? "");
  const approve = no?.code === "not-approved" && (view?.status.state === "approve" || view?.status.state === "replaced");
  return <>
    <button type="button" className={`icon-button sealed-lock${on ? "" : " is-open"}`} aria-label={on ? t("End-to-end encrypted") : t("Turn encryption on")} title={title} aria-busy={busy} onClick={() => void tap()}><Icon name={on ? "lock" : "lockOpen"} size={18} /></button>
    {box && <Sheet title={title} className="sealed-sheet" onClose={() => setBox(false)}>
      {on ? <>
        <SealSwitch chat={chat} onDone={() => setBox(false)} />
        <button type="button" className="tg-row seal-code" onClick={() => { setBox(false); onOpen(); }}><Icon name="key" size={20} /><span>{t("Security code")}</span><Icon name="chevron" size={18} /></button>
      </> : <>
        <p className="sealed-text" role="status">{!no ? t("Only the owner of the group can turn encryption on or off.")
          : !waits ? no.words
          : chat.group ? t("It turns on by itself once everyone here has opened INChat.") : t("It turns on by itself once {name} opens INChat.", { name: chat.name })}</p>
        <p className="sealed-text is-quiet">{t("Until then, the INChat server can read what is sent.")}</p>
        {approve && <div className="tg-sheet-actions"><button type="button" className="is-primary" onClick={() => { setBox(false); setEntering(true); }}>{t("Approve this device")}</button></div>}
      </>}
    </Sheet>}
    {entering && <EnterDevice onClose={() => setEntering(false)} />}
  </>;
}
/** The whole row is the button; the switch in it stays small. */
export const SealButton = ({ on, onClick }: { on: boolean; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} aria-label={t("End-to-end encryption")} className="seal-row" onClick={onClick}>
  <Icon name="shield" size={20} />
  <span className="seal-words"><strong>{t("End-to-end encryption")}</strong><small>{on ? t("Only people in this chat can read it.") : t("The INChat server can read what is sent.")}</small></span>
  <span className="seal-toggle"><Icon name={on ? "lock" : "lockOpen"} size={11} /></span>
</button>;
/** Encryption of one chat, on unless somebody turns it off: either of two people, and in a group its owner. */
export function SealSwitch({ chat, onDone }: { chat: Chat; onDone: () => void }) {
  const view = useSealingView();
  const { busy, error, go } = useStep();
  const [asking, setAsking] = useState(false);
  const on = chat.sealed?.on === true;
  if (!maySwitch(chat, view?.me ?? "")) return <p className="sealed-text is-quiet">{t("Only the owner of the group can turn encryption on or off.")}</p>;
  const turn = (work: (sealing: Sealing) => Promise<unknown>) => void go(work).then((done) => { if (done) onDone(); });
  return <div className="seal-switch" aria-busy={busy}>
    <SealButton on={on} onClick={() => { if (busy) return; if (on) setAsking(true); else turn((sealing) => sealing.turnOn(chat.id)); }} />
    <Problem>{error}</Problem>
    {asking && <ConfirmSheet title={t("Turn encryption off?")} icon="lockOpen" action={t("Turn off")} onClose={() => setAsking(false)} onConfirm={() => turn((sealing) => sealing.turnOff(chat.id))}
      message={chat.group ? t("The INChat server can read what is sent here from then on. Everyone in the group sees that you turned it off. What was sent before stays encrypted.") : t("The INChat server can read what is sent here from then on. {name} sees that you turned it off. What was sent before stays encrypted.", { name: chat.name })} />}
  </div>;
}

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
  return null;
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
