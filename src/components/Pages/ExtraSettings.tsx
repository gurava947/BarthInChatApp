// Settings screens for people lists, hidden words, the story archive (shown on the History page) and saved collections.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import type { FormEvent } from "react";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import type { AccountExtras, ArchivedStory, Chat } from "../../types";
import { api } from "../../services/api";
import { saveExtras, toggleInList, useExtras } from "../../services/extras";
import { getPrefs } from "../../utils/prefs";
import { dateText } from "../../utils/listTime";
import { Heading } from "./SettingsSections";
import { CallSettings } from "./MoreSettings";

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : t("Could not save. Try again.");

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
  // People only, not groups or Saved Messages; one chosen before that rule stays, so it can be taken off.
  const contacts = chats.filter((chat) => !chat.group || chosen.includes(chat.id));
  const people = contacts.filter((chat) => !needle || chat.name.toLowerCase().includes(needle));
  return <>
    <p className="settings-hint">{t(listInfo[listKey].hint)}</p>
    {contacts.length > 6 && <label className="search-box"><Icon name="search" size={18} /><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search people")} aria-label={t("Search people")} /></label>}
    {people.map((chat) => <label className="people-pick-row" key={chat.id}>
      <MiniFace id={chat.id} initials={chat.initials} className="people-pick-avatar" />
      <span className="people-pick-name">{chat.name}</span>
      <input type="checkbox" checked={chosen.includes(chat.id)} onChange={(event) => { setError(""); toggleInList(userId, listKey, chat.id, event.target.checked).catch((cause) => setError(errorText(cause))); }} aria-label={`${t(listInfo[listKey].title)}: ${chat.name}`} />
    </label>)}
    {!contacts.length && <p className="tg-empty">{t("Connect with people first, then add them here.")}</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function PeopleListsSettings({ userId, chats, onDevices }: { userId: string; chats: Chat[]; onDevices: () => void }) {
  const extras = useExtras();
  const [open, setOpen] = useState<ListKey | null>(null);
  if (open) return <>
    <button type="button" className="settings-inline-back" onClick={() => setOpen(null)}><Icon name="back" size={16} /> {t("All lists")}</button>
    <Heading>{t(listInfo[open].title)}</Heading>
    <PeopleList userId={userId} listKey={open} chats={chats} />
  </>;
  return <>
    {(Object.keys(listInfo) as ListKey[]).map((key) => <button type="button" className="setting-row setting-row-action" key={key} onClick={() => setOpen(key)}>
    <span className="setting-icon"><Icon name={key === "restricted" ? "block" : key === "hideStoryFrom" ? "eye" : key === "favorites" ? "bookmark" : "user"} size={19} /></span>
    <span className="setting-copy"><strong>{t(listInfo[key].title)}</strong><small>{extras[key].length ? t(extras[key].length === 1 ? "{count} person" : "{count} people", { count: extras[key].length }) : t("Nobody yet")}</small></span>
    <Icon name="chevron" size={18} className="setting-chevron" />
  </button>)}
    <CallSettings onDevices={onDevices} />
  </>;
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
    <p className="settings-hint">{t("Messages and comments that contain these words are folded away. Tap one to read it anyway.")}</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={word} onChange={(event) => setWord(event.target.value)} maxLength={40} placeholder={t("Add a word or phrase")} aria-label={t("Hidden word")} />
      <button type="submit" disabled={!word.trim()}>{t("Add")}</button>
    </form>
    <div className="hidden-words-list">{extras.hiddenWords.map((item) => <span className="hidden-word-chip" key={item}>{item}<button type="button" aria-label={t("Remove {word}", { word: item })} onClick={() => save(extras.hiddenWords.filter((value) => value !== item))}><Icon name="close" size={14} /></button></span>)}</div>
    {!extras.hiddenWords.length && <p className="tg-empty">{t("No hidden words yet.")}</p>}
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
    <p className="settings-hint">{t("Only you can see your archive. Stories are kept here after 24 hours.")}</p>
    {stories === null && <p className="tg-empty">{t("Loading…")}</p>}
    {stories?.map((story) => <div className="archive-row" key={story.id}>
      <span className="archive-date"><strong>{dateText(new Date(story.createdAt), { day: "numeric", month: "short" }, getPrefs().language)}</strong><small>{new Date(story.createdAt).getFullYear()}</small></span>
      <span className="archive-copy"><strong>{story.body || (story.hadMedia ? t("Photo or video") : t("Story"))}</strong><small>{story.hadMedia ? `${t("With media")} · ` : ""}{story.audience === "close" ? t("Close friends") : t("Everyone")}</small></span>
      <button type="button" className="icon-button" aria-label={t("Delete from archive")} onClick={() => void remove(story.id)}><Icon name="delete" size={18} /></button>
    </div>)}
    {stories && !stories.length && !error && <p className="tg-empty">{t("Stories you share will be archived here.")}</p>}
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
    <p className="settings-hint">{t("Group saved posts into collections. Add a post to a collection from its bookmark menu.")}</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder={t("New collection name")} aria-label={t("Collection name")} />
      <button type="submit" disabled={!name.trim()}>{t("Create")}</button>
    </form>
    {extras.collections.map((item) => <div className="archive-row" key={item.id}>
      <span className="setting-icon"><Icon name="folder" size={19} /></span>
      <span className="archive-copy"><strong>{item.name}</strong><small>{t(item.postIds.length === 1 ? "{count} post" : "{count} posts", { count: item.postIds.length })}</small></span>
      <button type="button" className="icon-button" aria-label={t("Delete collection {name}", { name: item.name })} onClick={() => save(extras.collections.filter((value) => value.id !== item.id))}><Icon name="delete" size={18} /></button>
    </div>)}
    {!extras.collections.length && <p className="tg-empty">{t("No collections yet.")}</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}
