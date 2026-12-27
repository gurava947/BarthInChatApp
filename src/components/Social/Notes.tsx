// The notes row above the chats: your own note, and the short notes people shared.
import { t } from "../../i18n";
import { labels } from "../../i18n/labels";
import { useState, type FormEvent } from "react";
import { Sheet } from "../Chats/Dialogs";
import { Glyph } from "./Glyph";
import { Face, ago, errorText, useSocial } from "./context";
import { handle } from "../../utils/username";
import type { UserNote } from "../../types";

export function NotesRow() {
  const { user, notes } = useSocial();
  const [opened, setOpened] = useState<UserNote | "mine" | null>(null);
  const live = notes.filter((note) => Date.parse(note.expiresAt) > Date.now());
  const mine = live.find((note) => note.authorId === user.id);
  const others = [...new Map(live.filter((note) => note.authorId !== user.id).reverse().map((note) => [note.authorId, note])).values()];
  return <div className="so-notes" aria-label="Notes">
    <button type="button" className="so-note" data-note-id={mine?.id} aria-label={mine ? "Change your note" : "Leave a note"} onClick={() => setOpened("mine")}>
      <span className={`so-note-bubble${mine ? "" : " is-empty"}`}>{mine?.text ?? t("Note…")}</span><Face id={user.id} name={user.name} size={72} /><small>{t("Your note")}</small>
    </button>
    {others.map((note) => <button type="button" className="so-note" key={note.id} aria-label={`${note.authorName}'s note: ${note.text}`} onClick={() => setOpened(note)}>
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
      notify("Note shared.");
      onClose();
    } catch (cause) {
      notify(errorText(cause, "Could not share this note."));
      setBusy(false);
    }
  };
  return <Sheet title={note ? "Your note" : "New note"} onClose={onClose} className="so-sheet so-note-sheet">
    <form onSubmit={(event) => void submit(event)}>
      <div className="so-note-stage"><Face id={user.id} name={user.name} size={96} />
        <textarea value={text} maxLength={60} rows={2} autoFocus aria-label="Note text" placeholder={note?.text ?? "Share a thought…"} onChange={(event) => setText(event.target.value)} /></div>
      <small className="so-hint">{text.length}/60 · disappears after 24 hours</small>
      <button type="submit" className="so-primary" disabled={busy || !text.trim()}>{busy ? "Sharing…" : note ? "Share a new note" : "Share"}</button>
      {note && <button type="button" className="so-quiet is-danger" onClick={() => { onClose(); void deleteNote(note.id).catch((cause: unknown) => notify(errorText(cause, "Could not delete this note."))); }}>Delete note</button>}
    </form>
  </Sheet>;
}

function OtherNote({ note, onClose }: { note: UserNote; onClose: () => void }) {
  const { chats, sendText, openProfile, notify } = useSocial();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const canReply = chats.some((chat) => chat.id === note.authorId);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await sendText(note.authorId, text.trim());
      notify(`Sent to ${note.authorName}.`);
      onClose();
    } catch (cause) {
      // The words stay, to be sent again.
      notify(errorText(cause));
      setBusy(false);
    }
  };
  return <Sheet title={`${note.authorName}'s note`} onClose={onClose} className="so-sheet so-note-sheet">
    <div className="so-note-stage"><button type="button" className="so-face-button" aria-label={`Open ${note.authorName}'s profile`} onClick={() => { onClose(); openProfile(note.authorId); }}><Face id={note.authorId} name={note.authorName} size={96} /></button><p>{note.text}</p></div>
    <small className="so-hint">{ago(note.createdAt)}</small>
    {canReply && <form className="so-comment-form" onSubmit={(event) => void submit(event)}><label><input value={text} maxLength={1000} placeholder="Reply…" aria-label="Reply to this note" onChange={(event) => setText(event.target.value)} />{text.trim() && <button type="submit" disabled={busy} aria-label="Send reply"><Glyph name="send" size={18} filled /></button>}</label></form>}
  </Sheet>;
}

/** People to follow, under the last chat. */
export function AccountsToFollow() {
  const { people, chats, followState, openPage, openProfile, toggleFollow } = useSocial();
  const [hidden, setHidden] = useState<string[]>([]);
  const list = [...people.values()].filter((person) => followState(person.id) === "none" && !hidden.includes(person.id) && !chats.some((chat) => chat.id === person.id)).slice(0, 5);
  if (!list.length) return null;
  return <section className="so-accounts" aria-label={t("People to connect with")}>
    <div className="so-section-head"><strong>{t("People to connect with")}</strong><button type="button" onClick={() => openPage("Explore")}>See all</button></div>
    {list.map((person) => <div className="so-row" key={person.id}>
      <button type="button" className="so-face-button" aria-label={`Open ${person.name}'s profile`} onClick={() => openProfile(person.id)}><Face id={person.id} name={person.name} size={50} /></button>
      <button type="button" className="so-row-main" onClick={() => openProfile(person.id)}><span><strong>{person.name}</strong><small>{handle(person)}</small></span></button>
      <button type="button" className="so-follow" aria-label={`${labels.connect} ${person.name}`} onClick={() => void toggleFollow(person.id)}>{labels.connect}</button>
      <button type="button" className="so-icon" aria-label={`Hide ${person.name}`} onClick={() => setHidden((current) => [...current, person.id])}><Glyph name="close" size={15} /></button>
    </div>)}
  </section>;
}
