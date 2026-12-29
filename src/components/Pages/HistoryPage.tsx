// What this person watched, saved and liked, the videos with the most likes, HD videos, and what was marked as interesting or not.
import { useEffect, useMemo, useState } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { Glyph, type GlyphName } from "../Social/Glyph";
import { MoreBelow } from "../Social/MoreBelow";
import { errorText, useSocial } from "../Social/context";
import { toggleInList, useExtras } from "../../services/extras";
import { forgetWatched, watchedNow } from "../../services/watched";
import { historyOf, type HistoryKind } from "../../utils/history";
import type { FeedPost } from "../../types";
import { PostGrid } from "./ExplorePage";

const parts: { kind: HistoryKind; name: string; glyph: GlyphName; empty: string; hint: string }[] = [
  { kind: "watched", name: "Watched", glyph: "clock", empty: "Nothing watched yet", hint: "Reels and videos you watch show here." },
  { kind: "saved", name: "Saved items", glyph: "save", empty: "Nothing saved yet", hint: "Tap the bookmark on a post to keep it here." },
  { kind: "liked", name: "Liked", glyph: "heart", empty: "No liked videos yet", hint: "Videos you like show here." },
  { kind: "top", name: "Most liked", glyph: "heart", empty: "No liked videos yet", hint: "The videos with the most likes show here." },
  { kind: "hd", name: "HD", glyph: "reels", empty: "No HD videos yet", hint: "Videos in 720p or better show here." },
  { kind: "interested", name: "Interested", glyph: "check", empty: "Nothing marked yet", hint: "Choose Interested in the menu of a reel or post." },
  { kind: "notInterested", name: "Not interested", glyph: "close", empty: "Nothing marked yet", hint: "Choose Not interested in the menu of a reel or post." },
];
type List = { ids: string[]; next: number | null };
/** The part that was open, and the lists as they were, so that coming back shows them at once. */
let lastKind: HistoryKind = "watched";
let kept: { userId: string; lists: Partial<Record<HistoryKind, List>> } = { userId: "", lists: {} };

export function HistoryPage({ onBack }: { onBack: () => void }) {
  const { user, feed, loadHistory, clearHistory, openReel, openPosts, notify } = useSocial();
  const extras = useExtras();
  if (kept.userId !== user.id) kept = { userId: user.id, lists: {} };
  const [kind, setKind] = useState(lastKind);
  const [lists, setLists] = useState(kept.lists);
  const [busy, setBusy] = useState(true);
  const [collectionId, setCollectionId] = useState("");
  const part = parts.find((item) => item.kind === kind)!;
  const list = lists[kind];
  const put = (of: HistoryKind, next: List) => setLists(kept.lists = { ...kept.lists, [of]: next });

  useEffect(() => {
    let live = true;
    setBusy(true);
    loadHistory(kind, 0)
      .then((first) => { if (live) put(kind, first); })
      .catch((cause: unknown) => { if (live && !kept.lists[kind]) notify(errorText(cause, t("Could not load your history."))); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = () => {
    if (busy || !list?.next) return;
    setBusy(true);
    loadHistory(kind, list.next)
      .then((page) => put(kind, { ids: [...new Set([...list.ids, ...page.ids])], next: page.next }))
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };

  const collection = kind === "saved" ? extras.collections.find((item) => item.id === collectionId) : undefined;
  const seen = watchedNow(user.id);
  const posts = useMemo(() => {
    const all = historyOf(kind, list?.ids ?? [], feed, extras, seen);
    return collection ? all.filter((post) => collection.postIds.includes(post.id)) : all;
  }, [kind, list, feed, extras, seen, collection]);

  const open = (post: FeedPost) => {
    if (post.kind === "reel") openReel(post.id);
    else openPosts(part.name, posts.filter((item) => item.kind === "post").map((item) => item.id), post.id);
  };
  const choose = (next: HistoryKind) => { lastKind = next; setKind(next); };
  /** Takes one out of what was watched, or takes back "Interested" and "Not interested". */
  const remove = kind === "watched" ? (post: FeedPost) => {
    forgetWatched(post.id);
    put(kind, { ids: (list?.ids ?? []).filter((id) => id !== post.id), next: list?.next ?? null });
    void clearHistory(post.id).catch((cause: unknown) => notify(errorText(cause)));
  } : kind === "interested" || kind === "notInterested" ? (post: FeedPost) => void toggleInList(user.id, kind, post.id, false).catch((cause: unknown) => notify(errorText(cause))) : undefined;
  const clear = async () => {
    try {
      if (!(await clearHistory())) return;
      forgetWatched();
      put("watched", { ids: [], next: null });
    } catch (cause) {
      notify(errorText(cause));
    }
  };

  return <section className="so-page so-history" aria-label={t("History")}>
    <header className="so-bar">
      <button type="button" className="so-icon" aria-label={t("Back")} onClick={onBack}><Glyph name="back" /></button>
      <h1>{t("History")}</h1>
      {kind === "watched" && posts.length > 0
        ? <button type="button" className="so-icon" aria-label={t("Clear watch history")} title={t("Clear watch history")} onClick={() => void clear()}><Icon name="delete" size={22} /></button>
        : <span className="so-icon" aria-hidden="true" />}
    </header>
    <div className="so-chips" role="tablist" aria-label={t("Parts of the history")}>
      {parts.map((item) => <button type="button" role="tab" key={item.kind} aria-selected={item.kind === kind} onClick={(event) => { event.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); choose(item.kind); }}>{t(item.name)}</button>)}
    </div>
    {kind === "saved" && extras.collections.length > 0 && <div className="so-chips" role="group" aria-label={t("Saved collections")}>
      {[{ id: "", name: t("All saved") }, ...extras.collections].map((item) => <button type="button" key={item.id} aria-pressed={collectionId === item.id} onClick={() => setCollectionId(item.id)}>{item.name}</button>)}
    </div>}
    <div role="tabpanel" aria-label={t(part.name)} key={kind}>
      {posts.length > 0 && <PostGrid posts={posts} label={t(part.name)} onOpen={open} onRemove={remove} />}
      {posts.length > 0 && list?.next && !collection && <MoreBelow onNear={more} key={list.next} />}
      {!posts.length && (busy && !list
        ? <div className="so-grid" aria-busy="true" aria-label={t("Loading")}>{Array.from({ length: 9 }, (_, index) => <span className="so-tile skeleton-block" key={index} />)}</div>
        : <div className="so-empty"><span><Glyph name={part.glyph} size={34} /></span><strong>{t(part.empty)}</strong><p>{t(part.hint)}</p></div>)}
    </div>
  </section>;
}
