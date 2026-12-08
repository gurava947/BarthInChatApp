import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../Icon";
import type { Chat } from "../../types";

/** Bottom sheet on phones, centred card on larger screens. Closes on Escape or backdrop press. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  // Subscribe once: re-subscribing while a key event is being dispatched (a parent re-rendering
  // because of the same Escape press) would make the browser skip this listener.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <div className="tg-backdrop" onClick={onClose}>
    <div className="tg-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
      <div className="tg-sheet-head"><strong>{title}</strong><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></div>
      {children}
    </div>
  </div>;
}

export function ConfirmSheet({ title, message, action, option, optionDefault = false, onConfirm, onClose }: {
  title: string;
  message: string;
  action: string;
  option?: string;
  optionDefault?: boolean;
  onConfirm: (optionChecked: boolean) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(optionDefault);
  return <Sheet title={title} onClose={onClose}>
    <p className="tg-sheet-text">{message}</p>
    {option && <label className="tg-check"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />{option}</label>}
    <div className="tg-sheet-actions">
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="is-danger" autoFocus onClick={() => { onClose(); onConfirm(checked); }}>{action}</button>
    </div>
  </Sheet>;
}

const reportReasons = ["I don't like it", "Child abuse", "Violence", "Illegal goods and services", "Illegal adult content", "Personal data", "Scam or fraud", "Copyright", "Spam", "Other"];

export function ReportSheet({ name, onReport, onClose }: { name: string; onReport: (reason: string, details: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  return <Sheet title="Report" onClose={onClose}>
    {!reason
      ? <>
        <p className="tg-sheet-text">What is wrong with {name}?</p>
        {reportReasons.map((item) => <button type="button" className="tg-row" key={item} onClick={() => setReason(item)}><span>{item}</span><Icon name="chevron" size={17} /></button>)}
      </>
      : <>
        <p className="tg-sheet-text">{reason}. Add details if you like.</p>
        <textarea className="tg-field" rows={3} maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} aria-label="Report details" />
        <div className="tg-sheet-actions">
          <button type="button" onClick={() => setReason("")}>Back</button>
          <button type="button" className="is-danger" onClick={() => { onClose(); onReport(reason, details); }}>Send report</button>
        </div>
        <p className="tg-hint">Reports are saved on this INChat server for its administrator.</p>
      </>}
  </Sheet>;
}

export function NewGroupSheet({ contacts, onCreate, onClose }: { contacts: Chat[]; onCreate: (name: string, memberIds: string[]) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  return <Sheet title="New group" onClose={onClose}>
    <input className="tg-field" autoFocus value={name} maxLength={60} placeholder="Group name" aria-label="Group name" onChange={(event) => setName(event.target.value)} />
    {contacts.map((contact) => <label className="tg-row" key={contact.id}>
      <span className="tg-mini-avatar" style={{ background: contact.bg, color: contact.fg }}>{contact.initials}</span>
      <span>{contact.name}</span>
      <input type="checkbox" checked={members.includes(contact.id)} onChange={() => setMembers((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} />
    </label>)}
    {!contacts.length && <p className="tg-sheet-text">Connect with someone first, then add them to a group.</p>}
    <div className="tg-sheet-actions">
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="is-primary" disabled={!name.trim() || !members.length} onClick={() => { onClose(); onCreate(name.trim(), members); }}>Create group</button>
    </div>
  </Sheet>;
}
