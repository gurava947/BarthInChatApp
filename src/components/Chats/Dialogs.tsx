import { t } from "../../i18n";
import { createContext, useContext, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { useLayer } from "../../utils/layers";
import { follow, isFlick, paceOf } from "../../utils/fling";
import { initials } from "../../utils/initials";
import { getPrefs } from "../../utils/prefs";
import type { Chat, IconName } from "../../types";

/** The colours of the chat a dialog was opened from, when they are not the app's own. */
export const Skin = createContext<CSSProperties | undefined>(undefined);

/** Every dialog in the app: from the bottom on phones, a card in the middle on larger screens. A question is a
    small card on both. Closes with Escape, the Back button, a press outside or a drag down. */
export function Sheet({ title, onClose, children, className = "", question = false }: { title: string; onClose: () => void; children: ReactNode; className?: string; question?: boolean }) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; x: number; shift: number; on: boolean; points: { at: number; place: number }[] } | null>(null);
  const skin = useContext(Skin);
  useLayer(onClose);
  const pull = (shift: number) => {
    if (sheetRef.current) sheetRef.current.style.translate = shift ? `0 ${shift}px` : "";
    backdropRef.current?.style.setProperty("--pulled", String(Math.min(1, shift / 400)));
  };
  const startDrag = (event: TouchEvent) => {
    drag.current = null;
    const target = event.target;
    if (question || event.touches.length !== 1 || !(target instanceof Element) || target.closest("input, textarea, select, canvas, .no-drag")) return;
    // Inside a scrolled list the finger scrolls the list, not the sheet.
    for (let node: Element | null = target; node && sheetRef.current?.contains(node); node = node.parentElement) if (node.scrollTop > 0) return;
    drag.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, shift: 0, on: false, points: [] };
  };
  const moveDrag = (event: TouchEvent) => {
    const state = drag.current;
    if (!state) return;
    const dx = event.touches[0].clientX - state.x;
    const dy = event.touches[0].clientY - state.y;
    if (!state.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy <= 0 || Math.abs(dx) > dy) { drag.current = null; return; }
      state.on = true;
      sheetRef.current?.classList.add("is-dragged");
    }
    follow(state.points, event.touches[0].clientY, event.timeStamp);
    state.shift = Math.max(0, dy);
    pull(state.shift);
  };
  const endDrag = (event: TouchEvent) => {
    const state = drag.current;
    const sheet = sheetRef.current;
    drag.current = null;
    if (!state?.on || !sheet) return;
    sheet.classList.remove("is-dragged");
    // The pace at the end decides, not the whole way: a sheet that is pushed back up stays, a short flick down closes it.
    const pace = paceOf(state.points, event.timeStamp);
    if (event.type === "touchcancel" || pace < -0.2 || (state.shift < 110 && !isFlick(state.shift, pace))) { pull(0); return; }
    // It leaves from where the finger let go; a sheet that refuses to close goes back up.
    onClose();
    window.setTimeout(() => { if (sheet === sheetRef.current) pull(0); }, 260);
  };
  // Always on top of the whole app, whichever sticky bar or scrolled list it was opened from.
  return createPortal(<div ref={backdropRef} className={`tg-backdrop${question ? " is-question" : ""}${skin ? " skin" : ""}`} style={skin} onClick={(event) => { event.stopPropagation(); onClose(); }} onTouchStart={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <div ref={sheetRef} className={`tg-sheet ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()} onTouchStart={startDrag} onTouchMove={moveDrag} onTouchEnd={endDrag} onTouchCancel={endDrag}>
      {!question && <>
        <span className="tg-sheet-grip" aria-hidden="true" />
        <div className="tg-sheet-head"><strong>{title}</strong><button type="button" className="icon-button" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={18} /></button></div>
      </>}
      {children}
    </div>
  </div>, document.querySelector(".app-shell.is-authenticated") ?? document.querySelector(".app-shell") ?? document.body);
}

/** A question with two answers. */
export function ConfirmSheet({ title, message, action, icon = "delete", option, optionDefault = false, danger = true, busy = false, onConfirm, onClose, onCancel }: {
  title: string;
  message: ReactNode;
  action: string;
  icon?: IconName;
  option?: string;
  optionDefault?: boolean;
  danger?: boolean;
  busy?: boolean;
  onConfirm: (optionChecked: boolean) => void;
  /** Takes the question off the page, whatever the answer was. */
  onClose: () => void;
  /** The answer was no. */
  onCancel?: () => void;
}) {
  const [checked, setChecked] = useState(optionDefault);
  const cancel = () => { onClose(); onCancel?.(); };
  return <Sheet title={title} onClose={cancel} question>
    <span className={`question-icon${danger ? " is-danger" : ""}`} aria-hidden="true"><Icon name={icon} size={24} /></span>
    <strong className="question-title">{title}</strong>
    <p className="question-text">{message}</p>
    {option && <label className="tg-check"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />{option}</label>}
    <div className="tg-sheet-actions">
      <button type="button" onClick={cancel}>{t("Cancel")}</button>
      <button type="button" className={danger ? "is-danger confirm-accept" : "is-primary confirm-accept"} autoFocus aria-busy={busy} disabled={busy} onClick={() => { onClose(); onConfirm(checked); }}>{action}</button>
    </div>
  </Sheet>;
}

/** Asked before a call leaves the history, in a chat and on the page of calls. */
export function DeleteCallSheet({ name, onDelete, onClose }: { name: string; onDelete: (everyone: boolean) => void; onClose: () => void }) {
  return <ConfirmSheet title={t("Delete call")} message={t("Delete this call from the history?")} action={t("Delete")} option={t("Also delete for {name}", { name })} optionDefault={getPrefs().deleteDefault !== "me"} onClose={onClose} onConfirm={onDelete} />;
}

const reportReasons = ["I don't like it", "Child abuse", "Violence", "Illegal goods and services", "Illegal adult content", "Personal data", "Scam or fraud", "Copyright", "Spam", "Other"];

export function ReportSheet({ name, onReport, onClose }: { name: string; onReport: (reason: string, details: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  return <Sheet title={t("Report")} onClose={onClose}>
    {!reason
      ? <>
        <p className="tg-sheet-text">{t("What is wrong with")}{" "}{name}?</p>
        {reportReasons.map((item) => <button type="button" className="tg-row" key={item} onClick={() => setReason(item)}><span>{t(item)}</span><Icon name="chevron" size={17} /></button>)}
      </>
      : <>
        <p className="tg-sheet-text">{t(reason)}{t(". Add details if you like.")}</p>
        <textarea className="tg-field" rows={3} maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} aria-label={t("Report details")} />
        <div className="tg-sheet-actions">
          <button type="button" onClick={() => setReason("")}>{t("Back")}</button>
          <button type="button" className="is-danger" onClick={() => { onClose(); onReport(reason, details); }}>{t("Send report")}</button>
        </div>
        <p className="tg-hint">{t("Only the people who run INChat see your report.")}</p>
      </>}
  </Sheet>;
}

/** Who is in a group. Its owner also renames it here, adds people and takes them out. */
export function GroupSheet({ chat, me, contacts, onRename, onAdd, onRemove, onClose }: {
  chat: Chat;
  me: string;
  contacts: Chat[];
  onRename: (name: string) => Promise<unknown>;
  onAdd: (memberIds: string[]) => Promise<unknown>;
  onRemove: (memberId: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState(chat.name);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const members = chat.group?.members ?? [];
  const mine = chat.group?.ownerId === me;
  const others = contacts.filter((contact) => !contact.group && !contact.blocked && !contact.unavailable && !members.some((member) => member.id === contact.id));
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } finally { setBusy(false); }
  };
  if (adding) return <Sheet title={t("Add people")} onClose={() => setAdding(false)}>
    {others.map((contact) => <label className="tg-row" key={contact.id}>
      <MiniFace id={contact.id} initials={contact.initials} className="tg-mini-avatar" />
      <span>{contact.name}</span>
      <input type="checkbox" checked={picked.includes(contact.id)} onChange={() => setPicked((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} />
    </label>)}
    {!others.length && <p className="tg-sheet-text">{t("Everyone you are connected with is already here.")}</p>}
    <p className="tg-hint">{t("They see only what is written after they join.")}</p>
    <div className="tg-sheet-actions">
      <button type="button" onClick={() => setAdding(false)}>{t("Cancel")}</button>
      <button type="button" className="is-primary" disabled={!picked.length || busy} onClick={() => void run(async () => { await onAdd(picked); setPicked([]); setAdding(false); })}>{t("Add")}</button>
    </div>
  </Sheet>;
  return <Sheet title={t("Group info")} onClose={onClose}>
    {mine
      ? <>
        <input className="tg-field" value={name} maxLength={60} aria-label={t("Group name")} onChange={(event) => setName(event.target.value)} />
        {name.trim() !== chat.name && <div className="tg-sheet-actions">
          <button type="button" onClick={() => setName(chat.name)}>{t("Cancel")}</button>
          <button type="button" className="is-primary" disabled={!name.trim() || busy} onClick={() => void run(() => onRename(name.trim()))}>{t("Save name")}</button>
        </div>}
        <button type="button" className="tg-row" onClick={() => setAdding(true)}><Icon name="contact" size={18} /><span>{t("Add people")}</span></button>
      </>
      : <p className="tg-sheet-text">{chat.name}</p>}
    {members.map((member) => <div className="tg-row" key={member.id}>
      <MiniFace id={member.id} initials={initials(member.name)} className="tg-mini-avatar" />
      <span>{member.name}</span>
      {member.id === chat.group?.ownerId
        ? <small>{t("Owner")}</small>
        : mine && <button type="button" className="icon-button" aria-label={t("Remove {name}", { name: member.name })} disabled={busy} onClick={() => setRemoving(member)}><Icon name="close" size={16} /></button>}
    </div>)}
    {removing && <ConfirmSheet title={t("Remove from group")} message={t("Remove {name} from “{name2}”?", { name: removing.name, name2: chat.name })} action={t("Remove")} onClose={() => setRemoving(null)} onConfirm={() => void run(() => onRemove(removing.id))} />}
  </Sheet>;
}

export function NewGroupSheet({ contacts, onCreate, onClose }: { contacts: Chat[]; onCreate: (name: string, memberIds: string[]) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  return <Sheet title={t("New group")} onClose={onClose}>
    <input className="tg-field" autoFocus value={name} maxLength={60} placeholder={t("Group name")} aria-label={t("Group name")} onChange={(event) => setName(event.target.value)} />
    {contacts.map((contact) => <label className="tg-row" key={contact.id}>
      <MiniFace id={contact.id} initials={contact.initials} className="tg-mini-avatar" />
      <span>{contact.name}</span>
      <input type="checkbox" checked={members.includes(contact.id)} onChange={() => setMembers((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} />
    </label>)}
    {!contacts.length && <p className="tg-sheet-text">{t("Connect with someone first, then add them to a group.")}</p>}
    <div className="tg-sheet-actions">
      <button type="button" onClick={onClose}>{t("Cancel")}</button>
      <button type="button" className="is-primary" disabled={!name.trim() || !members.length} onClick={() => { onClose(); onCreate(name.trim(), members); }}>{t("Create group")}</button>
    </div>
  </Sheet>;
}
