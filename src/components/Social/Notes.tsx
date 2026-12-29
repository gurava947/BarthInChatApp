// The notes row above the chats: your own note, and the short notes people shared.
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { t } from "../../i18n";
import { Sheet } from "../Chats/Dialogs";
import { Glyph } from "./Glyph";
import { ConnectButton } from "./People";
import { Face, ago, errorText, useSocial } from "./context";
import { handle } from "../../utils/username";
import type { UserNote } from "../../types";

export function NotesRow() {
  const { user, notes } = useSocial();
  const [opened, setOpened] = useState<UserNote | "mine" | null>(null);
  const live = notes.filter((note) => Date.parse(note.expiresAt) > Date.now());
  const mine = live.find((note) => note.authorId === user.id);
  const others = [...new Map(live.filter((note) => note.authorId !== user.id).reverse().map((note) => [note.authorId, note])).values()];
  return <div className="so-notes" aria-label={t("Notes")}>
    <button type="button" className="so-note" data-note-id={mine?.id} aria-label={mine ? t("Change your note") : t("Leave a note")} onClick={() => setOpened("mine")}>
      <span className={`so-note-bubble${mine ? "" : " is-empty"}`}>{mine?.text ?? t("Note…")}</span><Face id={user.id} name={user.name} size={72} /><small>{t("Your note")}</small>
    </button>
    {others.map((note) => <button type="button" className="so-note" key={note.id} aria-label={t("{name}'s note: {text}", { name: note.authorName, text: note.text })} onClick={() => setOpened(note)}>
      <span className="so-note-bubble">{note.text}</span><Face id={note.authorId} name={note.authorName} size={72} /><small>{note.authorName}</small>
    </button>)}
    {opened === "mine" && <OwnNote note={mine} onClose={() => setOpened(null)} />}
    {opened && opened !== "mine" && <OtherNote note={opened} onClose={() => setOpened(null)} />}
  </div>;
}

function OwnNote({ note, onClose }: { note?: UserNote; onClose: () => void }) {
  const { user, createNote, deleteNote, notify } = useSocial();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await createNote(text.trim());
      notify(t("Note shared."));
      onClose();
    } catch (cause) {
      notify(errorText(cause, t("Could not share this note.")));
      setBusy(false);
    }
  };
  return <Sheet title={note ? t("Your note") : t("New note")} onClose={onClose} className="so-sheet so-note-sheet">
    <form onSubmit={(event) => void submit(event)}>
      <div className="so-note-stage"><Face id={user.id} name={user.name} size={96} />
        <textarea value={text} maxLength={60} rows={2} autoFocus aria-label={t("Note text")} placeholder={note?.text ?? t("Share a thought…")} onChange={(event) => setText(event.target.value)} /></div>
      <small className="so-hint">{text.length}/60 · {t("disappears after 24 hours")}</small>
      <button type="submit" className="so-primary" disabled={busy || !text.trim()}>{busy ? t("Sharing…") : note ? t("Share a new note") : t("Share")}</button>
      {note && <button type="button" className="so-quiet is-danger" onClick={() => { onClose(); void deleteNote(note.id).catch((cause: unknown) => notify(errorText(cause, t("Could not delete this note.")))); }}>{t("Delete note")}</button>}
    </form>
  </Sheet>;
}

function OtherNote({ note, onClose }: { note: UserNote; onClose: () => void }) {
  const { chats, sendText, openProfile, notify } = useSocial();
  const [text, setText] = useState("");
  const canReply = chats.some((chat) => chat.id === note.authorId);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    onClose();
    void sendText(note.authorId, text.trim()).then(() => notify(t("Sent to {name}.", { name: note.authorName }))).catch((cause: unknown) => notify(errorText(cause)));
  };
  return <Sheet title={t("{name}'s note", { name: note.authorName })} onClose={onClose} className="so-sheet so-note-sheet">
    <div className="so-note-stage"><button type="button" className="so-face-button" aria-label={t("Open {name}'s profile", { name: note.authorName })} onClick={() => { onClose(); openProfile(note.authorId); }}><Face id={note.authorId} name={note.authorName} size={96} /></button><p>{note.text}</p></div>
    <small className="so-hint">{ago(note.createdAt)}</small>
    {canReply && <form className="so-comment-form" onSubmit={submit}><label><input value={text} maxLength={1000} placeholder={t("Reply…")} aria-label={t("Reply to this note")} onChange={(event) => setText(event.target.value)} />{text.trim() && <button type="submit" aria-label={t("Send reply")}><Glyph name="send" size={18} filled /></button>}</label></form>}
  </Sheet>;
}

/** People to connect with, under the last chat: a chat starts once the other accepts. */
export function AccountsToFollow() {
  const { people, chats, openPage, openProfile } = useSocial();
  const [hidden, setHidden] = useState<string[]>([]);
  const section = useRef<HTMLElement>(null);
  // At the top of the chat list its lower edge never cuts this heading in half: the section starts below the edge instead.
  useLayoutEffect(() => {
    const own = section.current, frame = own?.closest<HTMLElement>(".chat-list");
    if (!own || !frame) return;
    const place = () => {
      if (frame.scrollTop) return;
      own.style.marginTop = "";
      const words = own.querySelector("strong")!.getBoundingClientRect(), edge = frame.getBoundingClientRect().bottom;
      if (words.top < edge && words.bottom > edge) own.style.marginTop = `${Math.ceil(parseFloat(getComputedStyle(own).marginTop) + edge - words.top)}px`;
    };
    const watch = new ResizeObserver(place);
    watch.observe(frame);
    place();
    return () => watch.disconnect();
  });
  const list = [...people.values()].filter((person) => person.status !== "connected" && !hidden.includes(person.id) && !chats.some((chat) => chat.id === person.id)).slice(0, 5);
  if (!list.length) return null;
  return <section className="so-accounts" ref={section} aria-label={t("People to connect with")}>
    <div className="so-section-head"><strong>{t("People to connect with")}</strong><button type="button" onClick={() => openPage("Explore")}>{t("See all")}</button></div>
    {list.map((person) => <div className="so-row" key={person.id}>
      <button type="button" className="so-face-button" aria-label={t("Open {name}'s profile", { name: person.name })} onClick={() => openProfile(person.id)}><Face id={person.id} name={person.name} size={50} /></button>
      <button type="button" className="so-row-main" onClick={() => openProfile(person.id)}><span><strong>{person.name}</strong><small>{handle(person)}</small></span></button>
      <ConnectButton person={person} />
      <button type="button" className="so-icon" aria-label={t("Hide {name}", { name: person.name })} onClick={() => setHidden((current) => [...current, person.id])}><Glyph name="close" size={15} /></button>
    </div>)}
  </section>;
}
