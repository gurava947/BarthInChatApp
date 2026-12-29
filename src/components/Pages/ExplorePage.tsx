// Search: a photo and video grid, and people or posts once something is typed.
import { VideoStill } from "../Social/VideoStill";
import { t } from "../../i18n";
import { MoreBelow } from "../Social/MoreBelow";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "../Social/Glyph";
import { compact, useSocial } from "../Social/context";
import { PullToRefresh } from "../Social/usePull";
import { useExtras } from "../../services/extras";
import { useLayer } from "../../utils/layers";
import { Icon } from "../Icon";
import { PeopleSkeleton, PersonCard, PhoneContacts, ScanPerson, usePeopleSearch } from "../Social/People";
import { useOnline } from "../../utils/useOnline";
import { photoCopy } from "../../utils/speed";
import type { FeedPost } from "../../types";

function readRecent(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`inchat-explore-searches-${userId}`) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}

const PostTile = memo(function PostTile({ post, onOpen }: { post: FeedPost; onOpen: (post: FeedPost) => void }) {
  const type = post.media?.mimeType ?? "";
  return <button type="button" className="so-tile" data-post-id={post.id} aria-label={t("Open {kind} by {author}: {caption}", { kind: t(post.kind), author: post.authorName, caption: post.caption || t("No caption") })} onClick={() => onOpen(post)}>
    {type.startsWith("image/") ? <img src={photoCopy(post.media!.url, 140)} alt="" loading="lazy" decoding="async" /> : post.media && type.startsWith("video/") ? <VideoStill url={post.media.url} /> : <span className="so-tile-text">{post.caption}</span>}
    {post.kind === "reel" && <i className="so-tile-kind"><Glyph name="reels" size={17} filled /></i>}
    {post.gallery && <i className="so-tile-kind"><Glyph name="gallery" size={17} /></i>}
    {post.likeCount > 0 && <small><Glyph name="heart" size={12} filled />{compact(post.likeCount)}</small>}
  </button>;
});

const tilesAtOnce = 24;
/** A grid of posts. A screenful is drawn at first and more on the way down; `paused` while the grid is out of sight. With `onRemove` each has a small cross. */
export function PostGrid({ posts, onOpen, label, paused = false, onRemove }: { posts: FeedPost[]; onOpen: (post: FeedPost) => void; label?: string; paused?: boolean; onRemove?: (post: FeedPost) => void }) {
  const [drawn, setDrawn] = useState(tilesAtOnce);
  const run = useRef(onOpen);
  run.current = onOpen;
  const open = useCallback((post: FeedPost) => run.current(post), []);
  return <>
    <div className="so-grid" aria-label={label}>{posts.slice(0, drawn).map((post) => onRemove
      ? <div className="so-cell" key={post.id}><PostTile post={post} onOpen={open} /><button type="button" className="so-cell-remove" aria-label={t("Remove from this list")} onClick={() => onRemove(post)}><Glyph name="close" size={13} /></button></div>
      : <PostTile key={post.id} post={post} onOpen={open} />)}</div>
    {!paused && drawn < posts.length && <MoreBelow onNear={() => setDrawn((count) => count + tilesAtOnce)} />}
  </>;
}

/** What was typed when a result was opened, so going back shows the results again. */
let resumeQuery = "";

export function ExplorePage({ initialQuery = "" }: { initialQuery?: string }) {
  const { user, feed, openPage, openPosts, openProfile, openReel, refresh } = useSocial();
  const extras = useExtras();
  const [query, setQuery] = useState(initialQuery || resumeQuery);
  const [searching, setSearching] = useState(Boolean(query));
  const [recent, setRecent] = useState(() => readRecent(user.id));
  const [tab, setTab] = useState<"All" | "People" | "Posts" | "Reels">("All");
  const [scanning, setScanning] = useState(false);
  const { found, suggested, looking } = usePeopleSearch(query.startsWith("#") ? "" : query);
  const online = useOnline();
  const [allRecent, setAllRecent] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { resumeQuery = ""; }, []);
  useEffect(() => { if (initialQuery) { setQuery(initialQuery); setSearching(true); } }, [initialQuery]);
  const needle = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => feed.filter((post) => post.authorId === user.id || !extras.notInterested.includes(post.id)), [extras.notInterested, feed, user.id]);
  const grid = visible.filter((post) => post.media || post.caption);
  const matching = needle ? grid.filter((post) => `${post.authorName} ${post.caption}`.toLocaleLowerCase().includes(needle)) : [];
  const results = tab === "Posts" ? matching.filter((post) => post.kind === "post") : tab === "Reels" ? matching.filter((post) => post.kind === "reel") : tab === "People" ? [] : matching;
  const persons = tab === "Posts" || tab === "Reels" ? [] : needle ? found : suggested;
  const shownPersons = persons.slice(0, tab === "All" ? 5 : 60);
  const browse = tab === "Posts" ? grid.filter((post) => post.kind === "post") : tab === "Reels" ? grid.filter((post) => post.kind === "reel") : [];
  const shownPosts = needle ? results : browse;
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
  useLayer(leave, searching);
  const open = (post: FeedPost, list: FeedPost[], title: string) => {
    record();
    resumeQuery = query;
    if (post.kind === "reel") openReel(post.id);
    else openPosts(title, list.filter((item) => item.kind === "post").map((item) => item.id), post.id);
  };
  const visit = (id: string) => { record(); resumeQuery = query; openProfile(id); };

  return <section className="so-page so-explore" aria-label={t("Search")}>
    <header className="so-bar so-search-bar">
      {searching && <button type="button" className="so-icon" aria-label={t("Close search")} onClick={leave}><Glyph name="back" /></button>}
      <form className="so-field" role="search" onSubmit={(event) => { event.preventDefault(); record(); input.current?.blur(); }}>
        <Glyph name="search" size={18} />
        <input ref={input} value={query} enterKeyHint="search" placeholder={t("People, posts and reels")} aria-label={t("Search people, posts and topics")} onFocus={() => setSearching(true)} onChange={(event) => { setSearching(true); setQuery(event.target.value); }} />
        {!query && <button type="button" aria-label={t("Scan a profile code")} onClick={() => setScanning(true)}><Icon name="scan" size={20} /></button>}
        {query && <button type="button" aria-label={t("Clear search")} onClick={() => { setQuery(""); input.current?.focus(); }}><Glyph name="close" size={15} /></button>}
      </form>
      {!searching && <button type="button" className="so-icon" aria-label={t("History")} title={t("History")} onClick={() => openPage("History")}><Glyph name="clock" /></button>}
    </header>
    {!searching && <>
      <PullToRefresh onRefresh={refresh} />
      {grid.length
        ? <PostGrid posts={grid} onOpen={(post) => open(post, grid, "Explore")} />
        : <div className="so-empty"><span><Glyph name="gallery" size={34} /></span><strong>{t("Nothing to explore yet")}</strong><p>{t("Photos and reels people share will show here.")}</p></div>}
    </>}
    {searching && <div className="tg-tabs search-tabs" role="tablist" aria-label={t("What to search")}>{(["All", "People", "Posts", "Reels"] as const).map((name) => <button type="button" role="tab" key={name} aria-selected={tab === name} onClick={() => setTab(name)}>{t(name)}</button>)}</div>}
    {searching && <div className="so-search-panel" key={tab}>
      {!needle && (tab === "All" || tab === "People") && <PhoneContacts onOpen={visit} />}
      {!needle && tab === "All" && recent.length > 0 && <>
        <div className="so-section-head"><strong>{t("Recent")}</strong><button type="button" onClick={() => allRecent || recent.length <= 5 ? keep([]) : setAllRecent(true)}>{allRecent || recent.length <= 5 ? t("Clear all") : t("See all")}</button></div>
        {recent.slice(0, allRecent ? 12 : 5).map((term) => <div className="so-row" key={term}>
          <button type="button" className="so-row-main" onClick={() => { setQuery(term); record(term); }}><span className="so-round"><Glyph name="clock" size={20} /></span><span>{term}</span></button>
          <button type="button" className="so-icon" aria-label={t("Remove {term}", { term })} onClick={() => keep(recent.filter((item) => item !== term))}><Glyph name="close" size={15} /></button>
        </div>)}
      </>}
      {!needle && tab !== "People" && topics.length > 0 && <><div className="so-section-head"><strong>{t("Topics")}</strong></div><div className="so-chips">{topics.map((tag) => <button type="button" key={tag} onClick={() => { setQuery(tag); record(tag); }}>{tag}</button>)}</div></>}
      {shownPersons.length > 0 && !needle.startsWith("#") && <><div className="so-section-head"><strong>{needle ? t("People") : t("Suggested for you")}</strong>{persons.length > shownPersons.length && <button type="button" onClick={() => setTab("People")}>{t("See all")}</button>}</div>
        {shownPersons.map((person) => <PersonCard key={person.id} person={person} onOpen={visit} />)}</>}
      {looking && <PeopleSkeleton />}
      {shownPosts.length > 0 && <><div className="so-section-head"><strong>{t(tab === "All" ? "Posts and reels" : tab)}</strong></div><PostGrid posts={shownPosts} onOpen={(post) => open(post, shownPosts, "Posts")} /></>}
      {!looking && (needle || tab !== "All") && (!persons.length || needle.startsWith("#")) && !shownPosts.length && <div className="so-empty"><span><Glyph name="search" size={34} /></span><strong>{!needle ? t("Nothing here yet") : online ? t("No results") : t("You are offline")}</strong>{needle && <p>{online ? t("Nothing matches “{query}”.", { query: query.trim() }) : t("Nothing saved on this device matches “{query}”.", { query: query.trim() })}</p>}</div>}
    </div>}
    {scanning && <ScanPerson onOpen={visit} onClose={() => setScanning(false)} />}
  </section>;
}
