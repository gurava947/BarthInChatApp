// Settings screens for deleting messages, people lists, hidden words, the story archive and saved collections.
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "../Icon";
import type { AccountExtras, ArchivedStory, Chat } from "../../types";
import { api } from "../../services/api";
import { saveExtras, toggleInList, useExtras } from "../../services/extras";
import { setPrefs, usePrefs } from "../../utils/prefs";
import { Choices, Heading, ToggleRow } from "./SettingsSections";

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : "Could not save. Try again.";

export function DeleteSettings() {
  const prefs = usePrefs();
  return <>
    <ToggleRow icon="delete" title="Ask before deleting" description="Show a confirmation every time you delete messages" checked={prefs.deleteConfirm} onClick={() => setPrefs({ deleteConfirm: !prefs.deleteConfirm })} />
    <div className="settings-choice-block">
      <Choices label="When deleting my own messages" value={prefs.deleteDefault} options={[["ask", "Ask me"], ["me", "Delete for me"], ["everyone", "Delete for everyone"]] as const} onChange={(deleteDefault) => setPrefs({ deleteDefault })} />
      <Choices label="Undo time" value={prefs.deleteUndoSeconds} options={[[0, "Off"], [5, "5 seconds"], [10, "10 seconds"]] as const} onChange={(deleteUndoSeconds) => setPrefs({ deleteUndoSeconds })} />
    </div>
    <p className="settings-hint">With an undo time, deleted messages wait a few seconds before they are removed, so you can take it back. "Delete for everyone" only applies to messages you sent.</p>
  </>;
}

type ListKey = "closeFriends" | "hideStoryFrom" | "restricted" | "favorites";
const listInfo: Record<ListKey, { title: string; hint: string }> = {
  closeFriends: { title: "Close friends", hint: "Only these people see stories you share to Close friends." },
  hideStoryFrom: { title: "Hide story from", hint: "These people do not see any of your stories." },
  restricted: { title: "Restricted", hint: "Their comments on your posts and reels are hidden from you, and they are not told." },
  favorites: { title: "Favorites", hint: "Posts and reels from favorites are shown first." },
};

function PeopleList({ userId, listKey, chats }: { userId: string; listKey: ListKey; chats: Chat[] }) {
  const extras = useExtras();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const chosen = extras[listKey];
  const needle = filter.trim().toLowerCase();
  const people = chats.filter((chat) => !needle || chat.name.toLowerCase().includes(needle));
  return <>
    <p className="settings-hint">{listInfo[listKey].hint}</p>
    {chats.length > 6 && <label className="search-box"><Icon name="search" size={18} /><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search people" aria-label="Search people" /></label>}
    {people.map((chat) => <label className="people-pick-row" key={chat.id}>
      <span className="people-pick-avatar" style={{ background: chat.bg, color: chat.fg }}>{chat.initials}</span>
      <span className="people-pick-name">{chat.name}</span>
      <input type="checkbox" checked={chosen.includes(chat.id)} onChange={(event) => { setError(""); toggleInList(userId, listKey, chat.id, event.target.checked).catch((cause) => setError(errorText(cause))); }} aria-label={`${listInfo[listKey].title}: ${chat.name}`} />
    </label>)}
    {!chats.length && <p className="tg-empty">Connect with people first, then add them here.</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function PeopleListsSettings({ userId, chats }: { userId: string; chats: Chat[] }) {
  const extras = useExtras();
  const [open, setOpen] = useState<ListKey | null>(null);
  if (open) return <>
    <button type="button" className="settings-inline-back" onClick={() => setOpen(null)}><Icon name="back" size={16} /> All lists</button>
    <Heading>{listInfo[open].title}</Heading>
    <PeopleList userId={userId} listKey={open} chats={chats} />
  </>;
  return <>{(Object.keys(listInfo) as ListKey[]).map((key) => <button type="button" className="setting-row setting-row-action" key={key} onClick={() => setOpen(key)}>
    <span className="setting-icon"><Icon name={key === "restricted" ? "block" : key === "hideStoryFrom" ? "eye" : key === "favorites" ? "bookmark" : "user"} size={19} /></span>
    <span className="setting-copy"><strong>{listInfo[key].title}</strong><small>{extras[key].length ? `${extras[key].length} ${extras[key].length === 1 ? "person" : "people"}` : "Nobody yet"}</small></span>
    <Icon name="chevron" size={18} className="setting-chevron" />
  </button>)}</>;
}

export function HiddenWordsSettings({ userId }: { userId: string }) {
  const extras = useExtras();
  const [word, setWord] = useState("");
  const [error, setError] = useState("");
  const save = (hiddenWords: string[]) => { setError(""); saveExtras(userId, { hiddenWords }).catch((cause) => setError(errorText(cause))); };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = word.trim().slice(0, 40);
    if (!clean) return;
    if (!extras.hiddenWords.some((item) => item.toLowerCase() === clean.toLowerCase())) save([...extras.hiddenWords, clean]);
    setWord("");
  };
  return <>
    <p className="settings-hint">Messages and comments that contain these words are folded away. Tap one to read it anyway.</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={word} onChange={(event) => setWord(event.target.value)} maxLength={40} placeholder="Add a word or phrase" aria-label="Hidden word" />
      <button type="submit" disabled={!word.trim()}>Add</button>
    </form>
    <div className="hidden-words-list">{extras.hiddenWords.map((item) => <span className="hidden-word-chip" key={item}>{item}<button type="button" aria-label={`Remove ${item}`} onClick={() => save(extras.hiddenWords.filter((value) => value !== item))}><Icon name="close" size={14} /></button></span>)}</div>
    {!extras.hiddenWords.length && <p className="tg-empty">No hidden words yet.</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function StoryArchiveSettings({ userId }: { userId: string }) {
  const [stories, setStories] = useState<ArchivedStory[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api.storyArchive(userId).then((result) => { if (live) setStories(result.stories); }).catch((cause) => { if (live) { setStories([]); setError(errorText(cause)); } });
    return () => { live = false; };
  }, [userId]);
  const remove = async (id: string) => {
    setError("");
    try {
      await api.deleteArchivedStory(userId, id);
      setStories((list) => (list ?? []).filter((story) => story.id !== id));
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  return <>
    <p className="settings-hint">Only you can see your archive. Stories are kept here after they disappear from Updates.</p>
    {stories === null && <p className="tg-empty">Loading…</p>}
    {stories?.map((story) => <div className="archive-row" key={story.id}>
      <span className="archive-date"><strong>{new Date(story.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</strong><small>{new Date(story.createdAt).getFullYear()}</small></span>
      <span className="archive-copy"><strong>{story.body || (story.hadMedia ? "Photo or video" : "Story")}</strong><small>{story.hadMedia ? "With media · " : ""}{story.audience === "close" ? "Close friends" : "Everyone"}</small></span>
      <button type="button" className="icon-button" aria-label="Delete from archive" onClick={() => void remove(story.id)}><Icon name="delete" size={18} /></button>
    </div>)}
    {stories && !stories.length && !error && <p className="tg-empty">Stories you share will be archived here.</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function CollectionsSettings({ userId }: { userId: string }) {
  const extras = useExtras();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const save = (collections: AccountExtras["collections"]) => { setError(""); saveExtras(userId, { collections }).catch((cause) => setError(errorText(cause))); };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    save([...extras.collections, { id: `c${Date.now().toString(36)}`, name: clean, postIds: [] }]);
    setName("");
  };
  return <>
    <p className="settings-hint">Group saved posts into collections. Add a post to a collection from its bookmark menu.</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="New collection name" aria-label="Collection name" />
      <button type="submit" disabled={!name.trim()}>Create</button>
    </form>
    {extras.collections.map((item) => <div className="archive-row" key={item.id}>
      <span className="setting-icon"><Icon name="folder" size={19} /></span>
      <span className="archive-copy"><strong>{item.name}</strong><small>{item.postIds.length} {item.postIds.length === 1 ? "post" : "posts"}</small></span>
      <button type="button" className="icon-button" aria-label={`Delete collection ${item.name}`} onClick={() => save(extras.collections.filter((value) => value.id !== item.id))}><Icon name="delete" size={18} /></button>
    </div>)}
    {!extras.collections.length && <p className="tg-empty">No collections yet.</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}
