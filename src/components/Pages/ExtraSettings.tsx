// Settings screens for deleting messages, people lists, hidden words, the story archive and saved collections.
import { t } from "../../i18n";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import type { AccountExtras, ArchivedStory, Chat, IconName } from "../../types";
import { dissolve } from "../../utils/dust";
import { api } from "../../services/api";
import { saveExtras, toggleInList, useExtras } from "../../services/extras";
import { getPrefs, setPrefs, usePrefs } from "../../utils/prefs";
import { useLayer } from "../../utils/layers";
import { ConfirmSheet } from "../Chats/Dialogs";
import { Heading, ToggleRow, TryAgain } from "./SettingsSections";

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : "Could not save. Try again.";

type Option<Value> = { value: Value; title: string; hint: string; icon: IconName };

/** A modern radio group: one card per choice, with a short explanation. */
function OptionCards<Value extends string | number>({ label, value, options, onChange }: { label: string; value: Value; options: Option<Value>[]; onChange: (value: Value) => void }) {
  return <fieldset className="option-cards">
    <legend>{t(label)}</legend>
    <div className="option-cards-grid" role="radiogroup" aria-label={t(label)}>
      {options.map((option) => <button type="button" role="radio" aria-checked={value === option.value} key={option.value} className={`option-card${value === option.value ? " is-selected" : ""}`} onClick={() => onChange(option.value)}>
        <span className="option-card-icon"><Icon name={option.icon} size={18} /></span>
        <span className="option-card-copy"><strong>{t(option.title)}</strong><small>{t(option.hint)}</small></span>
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
    <ToggleRow icon="delete" title="Ask before deleting" description="Show a confirmation every time you delete something" checked={prefs.deleteConfirm} onClick={() => setPrefs({ deleteConfirm: !prefs.deleteConfirm })} />
    <OptionCards label="When I delete my own messages" value={prefs.deleteDefault} onChange={(deleteDefault) => setPrefs({ deleteDefault })} options={[
      { value: "ask", title: "Ask me each time", hint: "Choose for me or for everyone", icon: "chat" },
      { value: "me", title: "Delete for me", hint: "Others keep their copy", icon: "user" },
      { value: "everyone", title: "Delete for everyone", hint: "Removes it in both chats", icon: "contacts" },
    ]} />
    <OptionCards label="Undo time" value={prefs.deleteUndoSeconds} onChange={(deleteUndoSeconds) => setPrefs({ deleteUndoSeconds })} options={[
      { value: 0, title: "Off", hint: "Delete straight away", icon: "close" },
      { value: 5, title: "5 seconds", hint: "Quick second chance", icon: "back" },
      { value: 10, title: "10 seconds", hint: "More time to undo", icon: "calendar" },
    ]} />
    <OptionCards label="Delete animation" value={prefs.deleteAnimation} onChange={(deleteAnimation) => setPrefs({ deleteAnimation })} options={[
      { value: "dust", title: "Dust", hint: "Breaks into particles", icon: "ai" },
      { value: "shatter", title: "Glass", hint: "Breaks like glass and falls", icon: "image" },
      { value: "crumple", title: "Paper", hint: "Crumples and is thrown away", icon: "document" },
      { value: "pop", title: "Bubble", hint: "Swells and pops", icon: "chat" },
      { value: "slide", title: "Slide", hint: "Slides away to the side", icon: "send" },
      { value: "none", title: "None", hint: "Disappears instantly", icon: "eye" },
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
  const people = chats.filter((chat) => !needle || chat.name.toLowerCase().includes(needle));
  return <>
    <p className="settings-hint">{t(listInfo[listKey].hint)}</p>
    {chats.length > 6 && <label className="search-box"><Icon name="search" size={18} /><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search people")} aria-label={t("Search people")} /></label>}
    {people.map((chat) => <label className="people-pick-row" key={chat.id}>
      <MiniFace id={chat.id} initials={chat.initials} className="people-pick-avatar" />
      <span className="people-pick-name">{chat.name}</span>
      <input type="checkbox" checked={chosen.includes(chat.id)} onChange={(event) => { setError(""); toggleInList(userId, listKey, chat.id, event.target.checked).catch((cause) => setError(errorText(cause))); }} aria-label={`${listInfo[listKey].title}: ${chat.name}`} />
    </label>)}
    {!chats.length && <p className="tg-empty">{t("Connect with people first, then add them here.")}</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function PeopleListsSettings({ userId, chats }: { userId: string; chats: Chat[] }) {
  const extras = useExtras();
  const [open, setOpen] = useState<ListKey | null>(null);
  // Back goes from one list to the four lists first.
  useLayer(() => setOpen(null), open !== null);
  if (open) return <>
    <button type="button" className="settings-inline-back" onClick={() => setOpen(null)}><Icon name="back" size={16} /> {t("All lists")}</button>
    <Heading>{listInfo[open].title}</Heading>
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
  const save = (change: (words: string[]) => string[]) => { setError(""); return saveExtras(userId, (now) => ({ hiddenWords: change(now.hiddenWords) })).then(() => true, (cause) => { setError(errorText(cause)); return false; }); };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = word.trim().slice(0, 40);
    if (!clean) return;
    // The word leaves the field once it is saved, not before; what was typed meanwhile stays.
    void save((words) => words.some((item) => item.toLowerCase() === clean.toLowerCase()) ? words : [...words, clean]).then((saved) => { if (saved) setWord((typed) => typed.trim().slice(0, 40) === clean ? "" : typed); });
  };
  return <>
    <p className="settings-hint">{t("Messages and comments that contain these words are folded away. Tap one to read it anyway.")}</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={word} onChange={(event) => setWord(event.target.value)} maxLength={40} placeholder={t("Add a word or phrase")} aria-label="Hidden word" />
      <button type="submit" disabled={!word.trim()}>{t("Add")}</button>
    </form>
    <div className="hidden-words-list">{extras.hiddenWords.map((item) => <span className="hidden-word-chip" key={item}>{item}<button type="button" aria-label={`Remove ${item}`} onClick={() => void save((words) => words.filter((value) => value !== item))}><Icon name="close" size={14} /></button></span>)}</div>
    {!extras.hiddenWords.length && <p className="tg-empty">{t("No hidden words yet.")}</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

export function StoryArchiveSettings({ userId }: { userId: string }) {
  const [stories, setStories] = useState<ArchivedStory[] | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [asking, setAsking] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    api.storyArchive(userId).then((result) => { if (live) setStories(result.stories); }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : "Could not load the archive."); });
    return () => { live = false; };
  }, [userId, tries]);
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
    <p className="settings-hint">{t("Only you can see your archive. Stories are kept here after they disappear from Updates.")}</p>
    {stories === null && !error && <p className="tg-empty" role="status">{t("Loading…")}</p>}
    {stories?.map((story) => <div className="archive-row" key={story.id}>
      <span className="archive-date"><strong>{new Date(story.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</strong><small>{new Date(story.createdAt).getFullYear()}</small></span>
      <span className="archive-copy"><strong>{story.body || t(story.hadMedia ? "Photo or video" : "Story")}</strong><small>{story.hadMedia ? `${t("With media")} · ` : ""}{t(story.audience === "close" ? "Close friends" : "Everyone")}</small></span>
      <button type="button" className="icon-button" aria-label="Delete from archive" onClick={() => getPrefs().deleteConfirm ? setAsking(story.id) : void remove(story.id)}><Icon name="delete" size={18} /></button>
    </div>)}
    {stories && !stories.length && !error && <p className="tg-empty">{t("Stories you share will be archived here.")}</p>}
    {error && (stories ? <p className="feed-error" role="alert">{error}</p> : <TryAgain problem={error} onAgain={() => setTries(tries + 1)} />)}
    {asking && <ConfirmSheet title={t("Delete this story from the archive?")} message={t("It is removed for good.")} action={t("Delete")} onConfirm={() => { setAsking(""); void remove(asking); }} onClose={() => setAsking("")} />}
  </>;
}

export function CollectionsSettings({ userId }: { userId: string }) {
  const extras = useExtras();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState("");
  const save = (change: (collections: AccountExtras["collections"]) => AccountExtras["collections"]) => { setError(""); return saveExtras(userId, (now) => ({ collections: change(now.collections) })).then(() => true, (cause) => { setError(errorText(cause)); return false; }); };
  const remove = (id: string) => void save((collections) => collections.filter((value) => value.id !== id));
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim().slice(0, 40);
    if (!clean) return;
    void save((collections) => [...collections, { id: `c${Date.now().toString(36)}`, name: clean, postIds: [] }]).then((saved) => { if (saved) setName((typed) => typed.trim().slice(0, 40) === clean ? "" : typed); });
  };
  return <>
    <p className="settings-hint">{t("Group saved posts into collections. Add a post to a collection from its bookmark menu.")}</p>
    <form className="hidden-words-form" onSubmit={add}>
      <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder={t("New collection name")} aria-label="Collection name" />
      <button type="submit" disabled={!name.trim()}>{t("Create")}</button>
    </form>
    {extras.collections.map((item) => <div className="archive-row" key={item.id}>
      <span className="setting-icon"><Icon name="folder" size={19} /></span>
      <span className="archive-copy"><strong>{item.name}</strong><small>{t(item.postIds.length === 1 ? "{count} post" : "{count} posts", { count: item.postIds.length })}</small></span>
      <button type="button" className="icon-button" aria-label={`Delete collection ${item.name}`} onClick={() => getPrefs().deleteConfirm ? setAsking(item.id) : remove(item.id)}><Icon name="delete" size={18} /></button>
    </div>)}
    {!extras.collections.length && <p className="tg-empty">{t("No collections yet.")}</p>}
    {asking && <ConfirmSheet title={t("Delete this collection?")} message={t("The posts in it stay saved.")} action={t("Delete")} onConfirm={() => { setAsking(""); remove(asking); }} onClose={() => setAsking("")} />}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}
