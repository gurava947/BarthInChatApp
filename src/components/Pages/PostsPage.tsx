// A list of chosen posts, opened from a profile grid, the search grid, a link or the saved list.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "../Social/Glyph";
import { PostCard } from "../Social/PostCard";
import { useSocial } from "../Social/context";
import { useExtras } from "../../services/extras";

export type PostsView = { title: string; ids: string[]; startId?: string; saved?: boolean };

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
  return <section className="so-page so-posts" aria-label={view.title}>
    <header className="so-bar">
      <button type="button" className="so-icon" aria-label="Back" onClick={onBack}><Glyph name="back" /></button>
      <h1>{view.title}</h1>
      <span className="so-icon" aria-hidden="true" />
    </header>
    {view.saved && <div className="so-chips post-filter-chips" role="tablist" aria-label="Saved collections">
      {[["saved", "All saved"], ...extras.collections.map((item) => [item.id, item.name])].map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
    </div>}
    <div className="so-feed" ref={list}>
      {posts.map((post) => <PostCard key={post.id} post={post} />)}
      {!posts.length && !looking && <div className="so-empty"><span><Glyph name={view.saved ? "save" : "gallery"} size={34} /></span><strong>{view.saved ? "Nothing saved yet" : "This post is not available"}</strong><p>{view.saved ? "Tap the bookmark on a post to keep it here." : "It may have been deleted, or you may not be able to see it."}</p></div>}
    </div>
  </section>;
}
