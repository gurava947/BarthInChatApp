// A list of chosen posts, opened from a profile grid, the search grid, a link or the saved list.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n";
import { Glyph } from "../Social/Glyph";
import { PostCard } from "../Social/PostCard";
import { MoreBelow } from "../Social/MoreBelow";
import { useSocial } from "../Social/context";
import { useExtras } from "../../services/extras";

export type PostsView = { title: string; ids: string[]; startId?: string; saved?: boolean };

const cardsAtOnce = 6;

export function PostsPage({ view, onBack }: { view: PostsView; onBack: () => void }) {
  const { feed, loadPost } = useSocial();
  const extras = useExtras();
  const [filter, setFilter] = useState("saved");
  const list = useRef<HTMLDivElement>(null);
  const collection = extras.collections.find((item) => item.id === filter);
  const posts = useMemo(() => {
    if (view.saved) {
      const kept = collection && new Set(collection.postIds);
      return feed.filter((post) => kept ? kept.has(post.id) : post.saved);
    }
    const byId = new Map(feed.map((post) => [post.id, post]));
    return view.ids.flatMap((id) => byId.get(id) ?? []);
  }, [view, feed, collection]);
  // A few cards at a time: everything up to the post that was tapped, and more as the end comes near.
  const [drawn, setDrawn] = useState(() => Math.max(0, posts.findIndex((post) => post.id === view.startId)) + cardsAtOnce);
  // A post older than the ones that are loaded is brought by itself.
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    const missing = view.saved ? [] : view.ids.filter((id) => !feed.some((post) => post.id === id)).slice(0, 5);
    if (!missing.length) return;
    let live = true;
    setLooking(true);
    void Promise.allSettled(missing.map((id) => loadPost(id))).then(() => { if (live) setLooking(false); });
    return () => { live = false; };
  }, [view.ids, view.saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!view.startId) return;
    list.current?.querySelector(`[data-post-id="${CSS.escape(view.startId)}"]`)?.scrollIntoView({ block: "start" });
  }, [view.startId]);
  return <section className="so-page so-posts" aria-label={t(view.title)}>
    <header className="so-bar">
      <button type="button" className="so-icon" aria-label={t("Back")} onClick={onBack}><Glyph name="back" /></button>
      <h1>{t(view.title)}</h1>
      <span className="so-icon" aria-hidden="true" />
    </header>
    {view.saved && <div className="so-chips post-filter-chips" role="tablist" aria-label={t("Saved collections")}>
      {[["saved", t("All saved")], ...extras.collections.map((item) => [item.id, item.name])].map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={filter === id} onClick={() => { setFilter(id); setDrawn(cardsAtOnce); }}>{label}</button>)}
    </div>}
    <div className="so-feed" ref={list}>
      {posts.slice(0, drawn).map((post) => <PostCard key={post.id} post={post} />)}
      {drawn < posts.length && <MoreBelow onNear={() => setDrawn((count) => count + cardsAtOnce)} />}
      {!posts.length && !looking && <div className="so-empty"><span><Glyph name={view.saved ? "save" : "gallery"} size={34} /></span><strong>{view.saved ? t("Nothing saved yet") : t("This post is not available")}</strong><p>{view.saved ? t("Tap the bookmark on a post to keep it here.") : t("It may have been deleted, or you may not be able to see it.")}</p></div>}
    </div>
  </section>;
}
