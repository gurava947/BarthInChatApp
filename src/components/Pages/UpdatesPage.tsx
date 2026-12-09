import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Avatar } from "../Avatar";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { StoryUpdate, User, UserNote } from "../../types";
import "./Features.css";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function formattedExpiry(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `Expires ${date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export function UpdatesPage({ user, updates, notes, onAddUpdate, onViewUpdate, onCreateNote, onDeleteUpdate, onDeleteNote, notify, onOpenProfile }: {
  user: User;
  updates: StoryUpdate[];
  notes: UserNote[];
  onAddUpdate: (file: File | null, caption: string, audience?: "all" | "close") => Promise<void>;
  onViewUpdate: (updateId: string) => Promise<void>;
  onCreateNote: (text: string) => Promise<void>;
  onDeleteUpdate: (updateId: string) => Promise<boolean>;
  onDeleteNote: (noteId: string) => Promise<void>;
  notify: (message: string) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [storyTextOpen, setStoryTextOpen] = useState(false);
  const [storyText, setStoryText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [storyAuthor, setStoryAuthor] = useState<string | null>(null);
  const [storyIndex, setStoryIndex] = useState(0);
  const storyGroups = useMemo(() => {
    const groups = new Map<string, StoryUpdate[]>();
    for (const update of updates) {
      if (Date.parse(update.expiresAt) <= Date.now()) continue;
      const current = groups.get(update.authorId) ?? [];
      current.push(update);
      groups.set(update.authorId, current);
    }
    return [...groups.entries()].map(([authorId, items]) => ({ authorId, items, authorName: items[0].authorName, initials: items[0].initials ?? initials(items[0].authorName) }));
  }, [updates]);
  const ownStoryGroup = storyGroups.find((group) => group.authorId === user.id);
  const orderedStoryGroups = ownStoryGroup
    ? [ownStoryGroup, ...storyGroups.filter((group) => group.authorId !== user.id)]
    : storyGroups;
  const activeGroup = orderedStoryGroups.find((group) => group.authorId === storyAuthor);
  const activeStory = activeGroup?.items[storyIndex];

  const markStoryViewed = (story: StoryUpdate) => {
    if (story.authorId !== user.id && !story.viewed) {
      void onViewUpdate(story.id).catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not mark this story as viewed."));
    }
  };
  const openStory = (group: (typeof orderedStoryGroups)[number], index = 0) => {
    setStoryAuthor(group.authorId);
    setStoryIndex(index);
    markStoryViewed(group.items[index]);
  };

  const [closeOnly, setCloseOnly] = useState(false);
  const submitUpdate = async (file: File | null | undefined, caption = "") => {
    if ((!file && !caption.trim()) || busy) return;
    setBusy(true);
    try {
      await onAddUpdate(file ?? null, caption.trim(), closeOnly ? "close" : "all");
      notify(closeOnly ? "Shared with close friends." : "Update shared.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Could not share this update.");
    } finally {
      setBusy(false);
    }
  };
  const selectUpdateFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    submitUpdate(file);
  };
  const submitNote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = noteText.trim();
    if (!text) return;
    setBusy(true);
    setError("");
    try {
      await onCreateNote(text);
      setNoteText("");
      setNoteOpen(false);
      notify("Note shared for 24 hours.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share this note.");
    } finally {
      setBusy(false);
    }
  };
  const submitTextStory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = storyText.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      await onAddUpdate(null, text, closeOnly ? "close" : "all");
      setStoryText("");
      setStoryTextOpen(false);
      notify(closeOnly ? "Shared with close friends." : "Update shared.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share this story.");
    } finally {
      setBusy(false);
    }
  };
  const advanceStory = (step: number) => {
    if (!activeGroup) return;
    const next = storyIndex + step;
    if (next >= activeGroup.items.length) {
      const nextGroupIndex = orderedStoryGroups.findIndex((group) => group.authorId === activeGroup.authorId) + 1;
      if (nextGroupIndex >= orderedStoryGroups.length) setStoryAuthor(null);
      else openStory(orderedStoryGroups[nextGroupIndex]);
      return;
    }
    if (next < 0) {
      const previousGroupIndex = orderedStoryGroups.findIndex((group) => group.authorId === activeGroup.authorId) - 1;
      if (previousGroupIndex < 0) { setStoryIndex(0); return; }
      const previous = orderedStoryGroups[previousGroupIndex];
      openStory(previous, previous.items.length - 1);
      return;
    }
    setStoryIndex(next);
    markStoryViewed(activeGroup.items[next]);
  };

  return <section className="page-section updates-page">
    <div className="updates-content">
      <div className="updates-section-heading">
        <div><span className="eyebrow">LAST 24 HOURS</span><h2>Updates</h2></div>
        <div className="updates-heading-actions">
          <button type="button" className={`story-audience-toggle${closeOnly ? " is-close" : ""}`} aria-pressed={closeOnly} title="Who sees the stories you share next" onClick={() => setCloseOnly((value) => !value)}><Icon name="user" size={15} />{closeOnly ? "Close friends" : "Everyone"}</button>
          <button type="button" onClick={() => { setError(""); setStoryTextOpen(true); }}>Text story</button>
          <button className="primary-button" type="button" onClick={() => { setError(""); setNoteOpen(true); }}><Icon name="plus" size={16} />Add note</button>
        </div>
      </div>
      <div className="status-list">
        <div className={`status-card add-status${ownStoryGroup ? " has-own-update" : ""}`}>
          <span className="status-ring own-ring"><button className="status-avatar-action" type="button" disabled={busy} aria-label={ownStoryGroup ? "View your story" : "Add an update"} onClick={() => { if (ownStoryGroup) openStory(ownStoryGroup); else if (!busy) fileInput.current?.click(); }}><Avatar initials={initials(user.name)} bg="#e9f7ef" fg="#159b62" className="status-avatar" /><span className="status-plus"><Icon name="plus" size={15} /></span></button></span>
          <button className="status-story-action" type="button" disabled={busy} onClick={() => { if (!busy) fileInput.current?.click(); }}><strong>Your update</strong><small>{ownStoryGroup ? "Add another moment" : "Share a moment"}</small></button>
        </div>
        {/* Your own updates live in the first card (tap the avatar to view them), so they are not listed twice. */}
        {orderedStoryGroups.filter((group) => group.authorId !== user.id).map((group) => <div className="status-card" key={group.authorId}>
          <span className={`status-ring${group.authorId === user.id ? " has-stories" : group.items.every((item) => item.viewed) ? " seen" : ""}`}><button className="status-avatar-action" type="button" aria-label={`View ${group.authorName}'s status`} onClick={() => openStory(group)}><Avatar initials={group.initials} bg="#e2f3e8" fg="#159b62" className="status-avatar" /></button></span>
          <button className="status-story-action" type="button" onClick={() => openStory(group)}><strong>{group.authorId === user.id ? "Your story" : group.authorName}</strong><small>{group.items.length} update{group.items.length === 1 ? "" : "s"}</small></button>
        </div>)}
      </div>
      {notes.length > 0 && <div className="notes-list" aria-label="Recent notes">
        {notes.map((note) => <article className={`note-card${note.authorId === user.id ? " own-note" : ""}`} key={note.id} data-note-id={note.id}>
          <ProfileAvatarButton userId={note.authorId} name={note.authorName} initials={note.initials ?? initials(note.authorName)} bg="#e2f3e8" fg="#159b62" className="note-avatar-link" avatarClassName="note-avatar" onOpenProfile={onOpenProfile} />
          <span className="note-bubble"><strong>{note.authorId === user.id ? "You" : note.authorName}</strong><span>{note.text}</span><small>{formattedExpiry(note.expiresAt)}</small>{note.authorId === user.id && <button className="delete-note-button" type="button" aria-label="Delete your note" onClick={() => { void onDeleteNote(note.id).catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not delete this note.")); }}><Icon name="delete" size={14} /></button>}</span>
        </article>)}
      </div>}
    </div>

    <input ref={fileInput} className="visually-hidden" type="file" accept="image/*,video/*" onChange={selectUpdateFile} tabIndex={-1} aria-hidden="true" disabled={busy} />

    {noteOpen && <div className="feed-modal-backdrop note-composer-backdrop" onClick={() => !busy && setNoteOpen(false)}>
      <form className="feed-composer-modal" role="dialog" aria-modal="true" aria-labelledby="note-composer-title" onSubmit={submitNote} onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">24-HOUR NOTE</div><h2 id="note-composer-title">Share a note</h2></div><button type="button" className="icon-button" disabled={busy} aria-label="Close note composer" onClick={() => setNoteOpen(false)}><Icon name="close" /></button></div>
        <label className="feed-caption-label">Your note<textarea autoFocus value={noteText} onChange={(event) => setNoteText(event.target.value)} maxLength={120} rows={3} required placeholder="What’s on your mind?" /></label>
        {error && <p className="feed-error" role="alert">{error}</p>}
        <div className="feed-modal-actions"><button type="button" disabled={busy} onClick={() => setNoteOpen(false)}>Cancel</button><button className="primary-button" type="submit" disabled={busy || !noteText.trim()}>{busy ? "Sharing…" : "Share note"}</button></div>
      </form>
    </div>}

    {storyTextOpen && <div className="feed-modal-backdrop note-composer-backdrop" onClick={() => !busy && setStoryTextOpen(false)}>
      <form className="feed-composer-modal story-text-composer" role="dialog" aria-modal="true" aria-labelledby="story-composer-title" onSubmit={submitTextStory} onClick={(event) => event.stopPropagation()}>
        <div className="feed-modal-heading"><div><div className="eyebrow">24-HOUR STORY</div><h2 id="story-composer-title">Share a text story</h2></div><button type="button" className="icon-button" disabled={busy} aria-label="Close story composer" onClick={() => setStoryTextOpen(false)}><Icon name="close" /></button></div>
        <label className="feed-caption-label">Your story<textarea autoFocus value={storyText} onChange={(event) => setStoryText(event.target.value)} maxLength={1000} rows={5} required placeholder="Write a moment to share for 24 hours…" /></label>
        <label className="tg-check"><input type="checkbox" checked={closeOnly} onChange={(event) => setCloseOnly(event.target.checked)} />Close friends only</label>
        {error && <p className="feed-error" role="alert">{error}</p>}
        <div className="feed-modal-actions"><button type="button" disabled={busy} onClick={() => setStoryTextOpen(false)}>Cancel</button><button className="primary-button" type="submit" disabled={busy || !storyText.trim()}>{busy ? "Sharing…" : "Share story"}</button></div>
      </form>
    </div>}

    {activeStory && <div className="story-viewer-backdrop" role="dialog" aria-modal="true" aria-label={`${activeGroup?.authorName}'s story`} onClick={() => setStoryAuthor(null)}>
      <div className="story-viewer" onClick={(event) => event.stopPropagation()}>
        <div className="story-progress"><span style={{ width: `${((storyIndex + 1) / (activeGroup?.items.length ?? 1)) * 100}%` }} /></div>
        <div className="story-viewer-header"><ProfileAvatarButton userId={activeStory.authorId} name={activeStory.authorName} initials={activeStory.initials ?? initials(activeStory.authorName)} bg="#e2f3e8" fg="#159b62" className="mini-avatar-link" avatarClassName="mini-avatar" onOpenProfile={onOpenProfile} /><strong>{activeStory.authorName}</strong>{activeStory.audience === "close" && <span className="story-close-badge">Close friends</span>}<small>{formattedExpiry(activeStory.expiresAt)}</small>{activeStory.authorId === user.id && <button className="story-delete-button" type="button" aria-label="Delete this update" onClick={() => { void onDeleteUpdate(activeStory.id).then((deleted) => { if (deleted) setStoryAuthor(null); }).catch((cause: unknown) => notify(cause instanceof Error ? cause.message : "Could not delete this update.")); }}><Icon name="delete" size={16} /></button>}<button type="button" aria-label="Close story" onClick={() => setStoryAuthor(null)}><Icon name="close" /></button></div>
        <div className={`story-media${!activeStory.media ? " text-story" : ""}`}>
          {activeStory.media?.mimeType.startsWith("video/") && <video src={activeStory.media.url} controls autoPlay playsInline />}
          {activeStory.media?.mimeType.startsWith("image/") && <img src={activeStory.media.url} alt={activeStory.caption || `${activeStory.authorName}'s update`} />}
          {activeStory.caption && <p>{activeStory.caption}</p>}
        </div>
        <button className="story-previous" type="button" aria-label="Previous update" onClick={() => advanceStory(-1)}>‹</button>
        <button className="story-next" type="button" aria-label="Next update" onClick={() => advanceStory(1)}>›</button>
      </div>
    </div>}
  </section>;
}
