// Settings screens for deleting messages, people lists, hidden words, the story archive and saved collections.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import type { FormEvent } from "react";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import type { AccountExtras, ArchivedStory, Chat, IconName } from "../../types";
import { dissolve } from "../../utils/dust";
import { api } from "../../services/api";
import { saveExtras, toggleInList, useExtras } from "../../services/extras";
import { getPrefs, setPrefs, usePrefs } from "../../utils/prefs";
import { dateText } from "../../utils/listTime";
import { Heading, ToggleRow } from "./SettingsSections";

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : t("Could not save. Try again.");

type Option<Value> = { value: Value; title: string; hint: string; icon: IconName };

/** A modern radio group: one card per choice, with a short explanation. */
function OptionCards<Value extends string | number>({ label, value, options, onChange }: { label: string; value: Value; options: Option<Value>[]; onChange: (value: Value) => void }) {
  return <fieldset className="option-cards">
    <legend>{label}</legend>
    <div className="option-cards-grid" role="radiogroup" aria-label={label}>
      {options.map((option) => <button type="button" role="radio" aria-checked={value === option.value} key={option.value} className={`option-card${value === option.value ? " is-selected" : ""}`} onClick={() => onChange(option.value)}>
        <span className="option-card-icon"><Icon name={option.icon} size={18} /></span>
        <span className="option-card-copy"><strong>{option.title}</strong><small>{option.hint}</small></span>
        <span className="option-card-check" aria-hidden="true"><Icon name="check" size={14} /></span>
      </button>)}
    </div>
  </fieldset>;
}

export function DeleteSettings() {
  const prefs = usePrefs();
  const [playing, setPlaying] = useState(false);
  const preview = async () => {
    if (playing) return;
    setPlaying(true);
    const restore = await dissolve(".delete-demo .message-row", undefined, true);
    window.setTimeout(() => { restore(); setPlaying(false); }, 900);
  };
  return <>
    <div className="settings-intro-card">
      <span className="settings-intro-icon"><Icon name="delete" size={22} /></span>
      <span><strong>{t("Make deleting feel right")}</strong><small>{t("These choices apply to messages, calls, notes, stories and posts on this device.")}</small></span>
    </div>
    <ToggleRow icon="delete" title={t("Ask before deleting")} description={t("Show a confirmation every time you delete something")} checked={prefs.deleteConfirm} onClick={() => setPrefs({ deleteConfirm: !prefs.deleteConfirm })} />
    <OptionCards label={t("When I delete my own messages")} value={prefs.deleteDefault} onChange={(deleteDefault) => setPrefs({ deleteDefault })} options={[
      { value: "ask", title: t("Ask me each time"), hint: t("Choose for me or for everyone"), icon: "chat" },
      { value: "me", title: t("Delete for me"), hint: t("Others keep their copy"), icon: "user" },
      { value: "everyone", title: t("Delete for everyone"), hint: t("Removes it in both chats"), icon: "contacts" },
    ]} />
    <OptionCards label={t("Undo time")} value={prefs.deleteUndoSeconds} onChange={(deleteUndoSeconds) => setPrefs({ deleteUndoSeconds })} options={[
      { value: 0, title: t("Off"), hint: t("Delete straight away"), icon: "close" },
      { value: 5, title: t("5 seconds"), hint: t("Quick second chance"), icon: "back" },
      { value: 10, title: t("10 seconds"), hint: t("More time to undo"), icon: "calendar" },
    ]} />
    <OptionCards label={t("Delete animation")} value={prefs.deleteAnimation} onChange={(deleteAnimation) => setPrefs({ deleteAnimation })} options={[
      { value: "dust", title: t("Dust"), hint: t("Breaks into particles"), icon: "ai" },
      { value: "shatter", title: t("Glass"), hint: t("Breaks like glass and falls"), icon: "image" },
      { value: "crumple", title: t("Paper"), hint: t("Crumples and is thrown away"), icon: "document" },
      { value: "pop", title: t("Bubble"), hint: t("Swells and pops"), icon: "chat" },
      { value: "slide", title: t("Slide"), hint: t("Slides away to the side"), icon: "send" },
      { value: "none", title: t("None"), hint: t("Disappears instantly"), icon: "eye" },
    ]} />
    <div className="delete-demo">
      <div className="message-row mine"><div className="message-bubble mine-bubble">{t("This message will be deleted ✨")}</div></div>
      <button type="button" className="delete-demo-play" disabled={playing} onClick={() => void preview()}><Icon name="play" size={16} />{t("Preview")}</button>
    </div>
    <p className="settings-hint">{t("\"Delete for everyone\" only applies to messages you sent. With an undo time, a bar lets you take the delete back before it is final.")}</p>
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

export function PeopleListsSettings({ userId, chats }: { userId: string; chats: Chat[] }) {
  const extras = useExtras();
  const [open, setOpen] = useState<ListKey | null>(null);
  if (open) return <>
    <button type="button" className="settings-inline-back" onClick={() => setOpen(null)}><Icon name="back" size={16} /> {t("All lists")}</button>
    <Heading>{t(listInfo[open].title)}</Heading>
    <PeopleList userId={userId} listKey={open} chats={chats} />
  </>;
  return <>{(Object.keys(listInfo) as ListKey[]).map((key) => <button type="button" className="setting-row setting-row-action" key={key} onClick={() => setOpen(key)}>
    <span className="setting-icon"><Icon name={key === "restricted" ? "block" : key === "hideStoryFrom" ? "eye" : key === "favorites" ? "bookmark" : "user"} size={19} /></span>
    <span className="setting-copy"><strong>{t(listInfo[key].title)}</strong><small>{extras[key].length ? t(extras[key].length === 1 ? "{count} person" : "{count} people", { count: extras[key].length }) : t("Nobody yet")}</small></span>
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
