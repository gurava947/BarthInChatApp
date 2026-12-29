// What this person watched, saved and liked, the videos with the most likes, what was marked as interesting or not, and the
// archive of their stories. Opened from Settings; it takes the whole screen of a phone, and a swipe or Back leaves it.
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { Glyph, type GlyphName } from "../Social/Glyph";
import { MoreBelow } from "../Social/MoreBelow";
import { Thumb } from "../Social/PostSheets";
import { errorText, useSocial } from "../Social/context";
import { saveExtras, toggleInList, useExtras } from "../../services/extras";
import { forgetWatched, watchedNow } from "../../services/watched";
import { historyAt, historyOf, type HistoryKind, type HistoryPart } from "../../utils/history";
import { useLayer } from "../../utils/layers";
import type { FeedPost } from "../../types";
import { PostGrid } from "./ExplorePage";
import { StoryArchiveSettings } from "./ExtraSettings";

const parts: { kind: HistoryPart; name: string; glyph: GlyphName; empty: string; hint: string }[] = [
  { kind: "watched", name: "Watched", glyph: "clock", empty: "Nothing watched yet", hint: "Reels and videos you watch show here." },
  { kind: "saved", name: "Saved items", glyph: "save", empty: "Nothing saved yet", hint: "Tap the bookmark on a post to keep it here." },
  { kind: "liked", name: "Liked", glyph: "heart", empty: "No liked videos yet", hint: "Videos you like show here." },
  { kind: "top", name: "Most liked", glyph: "heart", empty: "No liked videos yet", hint: "The videos with the most likes show here." },
  { kind: "interested", name: "Interested", glyph: "check", empty: "Nothing marked yet", hint: "Choose Interested in the menu of a reel or post." },
  { kind: "notInterested", name: "Not interested", glyph: "close", empty: "Nothing marked yet", hint: "Choose Not interested in the menu of a reel or post." },
  { kind: "archive", name: "Stories archive", glyph: "archive", empty: "", hint: "" },
];
type List = { ids: string[]; next: number | null };
/** The lists as they were, so that coming back shows them at once. */
let kept: { userId: string; lists: Partial<Record<HistoryKind, List>> } = { userId: "", lists: {} };

function NewCollection({ onMake, onClose }: { onMake: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const make = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    onClose();
    onMake(name.trim());
  };
  return <Sheet title={t("New collection")} onClose={onClose}>
    <form className="sheet-form" onSubmit={make}>
      <label>{t("Collection name")}<input autoFocus value={name} maxLength={40} onChange={(event) => setName(event.target.value)} /></label>
      <div className="tg-sheet-actions"><button type="button" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="is-primary" disabled={!name.trim()}>{t("Create")}</button></div>
    </form>
  </Sheet>;
}

export function HistoryPage({ onBack }: { onBack: () => void }) {
  const { user, feed, loadHistory, clearHistory, openReel, openPosts, notify } = useSocial();
  const extras = useExtras();
  if (kept.userId !== user.id) kept = { userId: user.id, lists: {} };
  const [kind, setKind] = useState(historyAt.part);
  const [lists, setLists] = useState(kept.lists);
  const [busy, setBusy] = useState(true);
  const [collectionId, setCollectionId] = useState("");
  const [sheet, setSheet] = useState<"" | "new" | "delete">("");
  const part = parts.find((item) => item.kind === kind)!;
  const list = kind === "archive" ? undefined : lists[kind];
  const put = (of: HistoryKind, next: List) => setLists(kept.lists = { ...kept.lists, [of]: next });
  // No arrow on this page: the phone's Back, a swipe from the left edge or Escape.
  useLayer(onBack);

  useEffect(() => {
    if (kind === "archive") return;
    let live = true;
    setBusy(true);
    loadHistory(kind, 0)
      .then((first) => { if (live) put(kind, first); })
      .catch((cause: unknown) => { if (live && !kept.lists[kind]) notify(errorText(cause, t("Could not load your history."))); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = () => {
    if (busy || kind === "archive" || !list?.next) return;
    setBusy(true);
    loadHistory(kind, list.next)
      .then((page) => put(kind, { ids: [...new Set([...list.ids, ...page.ids])], next: page.next }))
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };

  const collection = kind === "saved" ? extras.collections.find((item) => item.id === collectionId) : undefined;
  // What is in the collection but further down the saved posts is loaded too, a page at a time.
  const missing = Boolean(collection && list?.next && collection.postIds.some((id) => !list.ids.includes(id)));
  useEffect(() => { if (missing && !busy) more(); }, [missing, busy, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = watchedNow(user.id);
  const posts = useMemo(() => {
    const all = kind === "archive" ? [] : historyOf(kind, list?.ids ?? [], feed, extras, seen);
    return collection ? all.filter((post) => collection.postIds.includes(post.id)) : all;
  }, [kind, list, feed, extras, seen, collection]);

  const open = (post: FeedPost) => {
    if (post.kind === "reel") openReel(post.id);
    else openPosts(part.name, posts.filter((item) => item.kind === "post").map((item) => item.id), post.id);
  };
  const choose = (next: HistoryPart) => { historyAt.part = next; setKind(next); };
  const failed = (cause: unknown) => notify(errorText(cause));
  /** Takes one out of what was watched, or takes back "Interested" and "Not interested". */
  const remove = kind === "watched" ? (post: FeedPost) => {
    forgetWatched(post.id);
    put(kind, { ids: (list?.ids ?? []).filter((id) => id !== post.id), next: list?.next ?? null });
    void clearHistory(post.id).catch(failed);
  } : kind === "interested" || kind === "notInterested" ? (post: FeedPost) => void toggleInList(user.id, kind, post.id, false).catch(failed) : undefined;
  const clear = async () => {
    try {
      if (!(await clearHistory())) return;
      forgetWatched();
      put("watched", { ids: [], next: null });
    } catch (cause) {
      failed(cause);
    }
  };
  const makeCollection = (name: string) => {
    const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setCollectionId(id);
    void saveExtras(user.id, { collections: [...extras.collections, { id, name, postIds: [] }] }).catch(failed);
  };
  const deleteCollection = () => {
    setCollectionId("");
    void saveExtras(user.id, { collections: extras.collections.filter((item) => item.id !== collection?.id) }).catch(failed);
  };

  const loading = busy && (!list || missing);
  const grid = <>
    {posts.length > 0 && <PostGrid posts={posts} label={collection?.name ?? t(part.name)} onOpen={open} onRemove={remove} />}
    {posts.length > 0 && list?.next && !collection && <MoreBelow onNear={more} key={list.next} />}
    {!posts.length && (loading
      ? <div className="so-grid" aria-busy="true" aria-label={t("Loading")}>{Array.from({ length: 9 }, (_, index) => <span className="so-tile skeleton-block" key={index} />)}</div>
      : collection
        ? <div className="so-empty"><span><Glyph name="save" size={34} /></span><strong>{t("Nothing in this collection yet")}</strong><p>{t("Tap the bookmark on a post, then choose this collection.")}</p></div>
        : <div className="so-empty"><span><Glyph name={part.glyph} size={34} /></span><strong>{t(part.empty)}</strong><p>{t(part.hint)}</p></div>)}
  </>;

  return <section className="so-page so-history" aria-label={t("History")}>
    <header className="so-history-top">
      <div className="so-history-name">
        <h1>{t("History")}</h1>
        {/* Not to be seen until the Tab key or a screen reader comes to it. */}
        <button type="button" className="so-history-back" aria-label={t("Back")} onClick={onBack}>{t("Back")}</button>
        {kind === "watched" && posts.length > 0 && <button type="button" className="so-icon" aria-label={t("Clear watch history")} title={t("Clear watch history")} onClick={() => void clear()}><Icon name="delete" size={20} /></button>}
      </div>
      <div className="so-chips" role="tablist" aria-label={t("Parts of the history")}>
        {parts.map((item) => <button type="button" role="tab" key={item.kind} aria-selected={item.kind === kind} onClick={(event) => { event.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); choose(item.kind); }}>{t(item.name)}</button>)}
      </div>
    </header>
    <div role="tabpanel" aria-label={t(part.name)} key={kind}>
      {kind === "archive" ? <div className="so-history-stories"><StoryArchiveSettings userId={user.id} /></div>
        : kind !== "saved" ? grid
          : <div className="so-shelf">
            <div className="so-shelf-list" role="group" aria-label={t("Collections")}>
              <button type="button" aria-pressed={!collection} onClick={() => setCollectionId("")}><span className="so-thumb"><Glyph name="save" size={24} /></span><strong>{t("All saved")}</strong></button>
              {extras.collections.map((item) => <button type="button" key={item.id} aria-pressed={collection?.id === item.id} onClick={() => setCollectionId(item.id)}>
                <Thumb post={feed.find((post) => post.id === item.postIds[0])} size={56} /><strong>{item.name}</strong><small>{item.postIds.length}</small>
              </button>)}
              <button type="button" onClick={() => setSheet("new")}><span className="so-thumb"><Glyph name="plus" size={24} /></span><strong>{t("New collection")}</strong></button>
            </div>
            <div className="so-shelf-posts">
              {collection && <div className="so-shelf-name"><strong>{collection.name}</strong><button type="button" className="so-icon" aria-label={t("Delete collection {name}", { name: collection.name })} title={t("Delete collection {name}", { name: collection.name })} onClick={() => setSheet("delete")}><Icon name="delete" size={20} /></button></div>}
              {grid}
            </div>
          </div>}
    </div>
    {sheet === "new" && <NewCollection onMake={makeCollection} onClose={() => setSheet("")} />}
    {sheet === "delete" && collection && <ConfirmSheet title={t("Delete collection {name}", { name: collection.name })} message={t("The posts in it stay in All saved.")} action={t("Delete")} onClose={() => setSheet("")} onConfirm={deleteCollection} />}
  </section>;
}
