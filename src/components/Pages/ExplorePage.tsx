// Search: a photo and video grid, and people or posts once something is typed.
import { useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "../Social/Glyph";
import { FaceButton, FollowButton, compact, useSocial } from "../Social/context";
import { PullToRefresh } from "../Social/usePull";
import { useExtras } from "../../services/extras";
import type { FeedPost } from "../../types";

function readRecent(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`inchat-explore-searches-${userId}`) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function PostTile({ post, onOpen }: { post: FeedPost; onOpen: () => void }) {
  const type = post.media?.mimeType ?? "";
  return <button type="button" className="so-tile" data-post-id={post.id} aria-label={`Open ${post.kind} by ${post.authorName}: ${post.caption || "No caption"}`} onClick={onOpen}>
    {type.startsWith("image/") ? <img src={post.media?.url} alt="" loading="lazy" /> : type.startsWith("video/") ? <video src={`${post.media?.url}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} /> : <span className="so-tile-text">{post.caption}</span>}
    {post.kind === "reel" && <i className="so-tile-kind"><Glyph name="reels" size={17} filled /></i>}
    {post.likeCount > 0 && <small><Glyph name="heart" size={12} filled />{compact(post.likeCount)}</small>}
  </button>;
}

/** What was typed when a result was opened, so going back shows the results again. */
let resumeQuery = "";

export function ExplorePage({ initialQuery = "" }: { initialQuery?: string }) {
  const { user, people, feed, openPosts, openProfile, openReel, refresh } = useSocial();
  const extras = useExtras();
  const [query, setQuery] = useState(initialQuery || resumeQuery);
  const [searching, setSearching] = useState(Boolean(query));
  const [recent, setRecent] = useState(() => readRecent(user.id));
  const [allRecent, setAllRecent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { resumeQuery = ""; }, []);
  useEffect(() => { if (initialQuery) { setQuery(initialQuery); setSearching(true); } }, [initialQuery]);
  const needle = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => feed.filter((post) => post.authorId === user.id || !extras.notInterested.includes(post.id)), [extras.notInterested, feed, user.id]);
  const grid = visible.filter((post) => post.media || post.caption);
  const persons = [...people.values()].filter((person) => !needle || `${person.name} ${person.email.split("@")[0]}`.toLocaleLowerCase().includes(needle)).slice(0, 30);
  const results = needle ? grid.filter((post) => `${post.authorName} ${post.caption}`.toLocaleLowerCase().includes(needle)) : [];
  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of visible) for (const tag of post.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []) counts.set(tag.toLocaleLowerCase(), (counts.get(tag.toLocaleLowerCase()) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([tag]) => tag);
  }, [visible]);
  const keep = (next: string[]) => {
    setRecent(next);
    if (next.length) localStorage.setItem(`inchat-explore-searches-${user.id}`, JSON.stringify(next));
    else localStorage.removeItem(`inchat-explore-searches-${user.id}`);
  };
  const record = (value = query) => {
    const term = value.trim();
    if (term) keep([term, ...recent.filter((item) => item.toLocaleLowerCase() !== term.toLocaleLowerCase())].slice(0, 12));
  };
  const leave = () => { setSearching(false); setQuery(""); input.current?.blur(); };
  const open = (post: FeedPost, list: FeedPost[], title: string) => {
    record();
    resumeQuery = query;
    if (post.kind === "reel") openReel(post.id);
    else openPosts(title, list.filter((item) => item.kind === "post").map((item) => item.id), post.id);
  };
  const visit = (id: string) => { record(); resumeQuery = query; openProfile(id); };

  return <section className="so-page so-explore" aria-label="Search">
    <header className="so-bar so-search-bar">
      {searching && <button type="button" className="so-icon" aria-label="Close search" onClick={leave}><Glyph name="back" /></button>}
      <form className="so-field" role="search" onSubmit={(event) => { event.preventDefault(); record(); input.current?.blur(); }}>
        <Glyph name="search" size={18} />
        <input ref={input} value={query} enterKeyHint="search" placeholder="Search" aria-label="Search people, posts and topics" onFocus={() => setSearching(true)} onChange={(event) => { setSearching(true); setQuery(event.target.value); }} onKeyDown={(event) => { if (event.key === "Escape") leave(); }} />
        {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); input.current?.focus(); }}><Glyph name="close" size={15} /></button>}
      </form>
      {!searching && <button type="button" className="so-icon" aria-label="Saved posts" onClick={() => openPosts("Saved", [], undefined, true)}><Glyph name="save" /></button>}
    </header>
    {!searching && <>
      <PullToRefresh onRefresh={refresh} />
      {grid.length
        ? <div className="so-grid">{grid.map((post) => <PostTile key={post.id} post={post} onOpen={() => open(post, grid, "Explore")} />)}</div>
        : <div className="so-empty"><span><Glyph name="gallery" size={34} /></span><strong>Nothing to explore yet</strong><p>Photos and reels people share will show here.</p></div>}
    </>}
    {searching && <div className="so-search-panel">
      {!needle && recent.length > 0 && <>
        <div className="so-section-head"><strong>Recent</strong><button type="button" onClick={() => allRecent || recent.length <= 5 ? keep([]) : setAllRecent(true)}>{allRecent || recent.length <= 5 ? "Clear all" : "See all"}</button></div>
        {recent.slice(0, allRecent ? 12 : 5).map((term) => <div className="so-row" key={term}>
          <button type="button" className="so-row-main" onClick={() => { setQuery(term); record(term); }}><span className="so-round"><Glyph name="clock" size={20} /></span><span>{term}</span></button>
          <button type="button" className="so-icon" aria-label={`Remove ${term}`} onClick={() => keep(recent.filter((item) => item !== term))}><Glyph name="close" size={15} /></button>
        </div>)}
      </>}
      {!needle && topics.length > 0 && <><div className="so-section-head"><strong>Topics</strong></div><div className="so-chips">{topics.map((tag) => <button type="button" key={tag} onClick={() => { setQuery(tag); record(tag); }}>{tag}</button>)}</div></>}
      {persons.length > 0 && !needle.startsWith("#") && <><div className="so-section-head"><strong>{needle ? "People" : "Suggested for you"}</strong></div>
        {persons.map((person) => <div className="so-row" key={person.id}>
          <FaceButton id={person.id} name={person.name} size={46} onClick={() => visit(person.id)} />
          <button type="button" className="so-row-main" onClick={() => visit(person.id)}><span><strong>{person.name}</strong><small>{person.email.split("@")[0]}</small></span></button>
          <FollowButton id={person.id} name={person.name} />
        </div>)}</>}
      {results.length > 0 && <><div className="so-section-head"><strong>Posts and reels</strong></div><div className="so-grid">{results.map((post) => <PostTile key={post.id} post={post} onOpen={() => open(post, results, "Posts")} />)}</div></>}
      {needle && !persons.length && !results.length && <div className="so-empty"><span><Glyph name="search" size={34} /></span><strong>No results</strong><p>Nothing matches “{query.trim()}”.</p></div>}
    </div>}
  </section>;
}
