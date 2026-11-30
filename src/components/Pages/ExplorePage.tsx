import { useMemo, useState } from "react";
import { Avatar } from "../Avatar";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { DirectoryUser, FeedPost } from "../../types";
import "./Features.css";

type ExploreFilter = "all" | "people" | "posts" | "shop";

const shopProducts = [
  { id: "linen-tote", name: "Everyday linen tote", category: "Lifestyle", price: "$24", tone: "shop-sand", badge: "Bestseller" },
  { id: "desk-lamp", name: "Soft glow desk lamp", category: "Home", price: "$48", tone: "shop-sky", badge: "New" },
  { id: "travel-mug", name: "Ceramic travel mug", category: "Daily", price: "$19", tone: "shop-mint", badge: "Popular" },
  { id: "studio-notebook", name: "Studio notes set", category: "Stationery", price: "$16", tone: "shop-lilac", badge: "Limited" },
];

function personInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function readRecent(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`inchat-explore-searches-${userId}`) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function ExplorePage({ userId, people, feed, initialQuery = "", onConnect, onOpenPost, onOpenProfile }: {
  userId: string;
  people: DirectoryUser[];
  feed: FeedPost[];
  initialQuery?: string;
  onConnect: (authorId: string) => void;
  onOpenPost: (postId: string, kind: "post" | "reel") => void;
  onOpenProfile: (userId: string) => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [filter, setFilter] = useState<ExploreFilter>("all");
  const [cart, setCart] = useState<string[]>([]);
  const [savedProducts, setSavedProducts] = useState<string[]>([]);
  const [recent, setRecent] = useState(() => readRecent(userId));
  const needle = query.trim().toLocaleLowerCase();
  const peopleResults = useMemo(() => people.filter((person) =>
    !needle || `${person.name} ${person.email}`.toLocaleLowerCase().includes(needle),
  ), [needle, people]);
  const postResults = useMemo(() => feed.filter((post) =>
    !needle || `${post.authorName} ${post.caption}`.toLocaleLowerCase().includes(needle),
  ), [feed, needle]);
  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of feed) {
      for (const tag of post.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []) {
        const normalized = tag.toLocaleLowerCase();
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([tag]) => tag);
  }, [feed]);
  const recordSearch = (value = query) => {
    const term = value.trim();
    if (!term) return;
    const next = [term, ...recent.filter((item) => item.toLocaleLowerCase() !== term.toLocaleLowerCase())].slice(0, 8);
    setRecent(next);
    localStorage.setItem(`inchat-explore-searches-${userId}`, JSON.stringify(next));
  };
  const clearRecent = () => {
    setRecent([]);
    localStorage.removeItem(`inchat-explore-searches-${userId}`);
  };

  return <section className="page-section explore-page" aria-labelledby="explore-heading">
    <header className="explore-heading"><div><p className="eyebrow">FIND YOUR NEXT FAVOURITE</p><h1 id="explore-heading">Explore</h1><p>Search people, posts and topics across the content currently loaded in INChat.</p></div></header>
    <form className="explore-search" onSubmit={(event) => { event.preventDefault(); recordSearch(); }}>
      <Icon name="search" size={19} />
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people, captions or #topics" aria-label="Search people, posts and topics" />
      {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><Icon name="close" size={17} /></button>}
      <button className="explore-search-submit" type="submit">Search</button>
    </form>
    <div className="explore-filters" role="group" aria-label="Search result type">
      {(["all", "people", "posts", "shop"] as const).map((item) => <button key={item} type="button" className={filter === item ? "active" : ""} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === "all" ? "All" : item === "people" ? "People" : item === "posts" ? "Posts" : "Shop"}</button>)}
    </div>
    {(filter === "shop" || filter === "all") && <section className="shop-section" aria-label="Shopping"><div className="explore-section-heading"><div><p className="eyebrow">SHOPPING</p><h2>Things worth bringing home</h2></div><span>{cart.length} in cart</span></div><div className="shop-grid">{shopProducts.filter((product) => !needle || `${product.name} ${product.category}`.toLocaleLowerCase().includes(needle)).map((product) => <article className="shop-card" key={product.id}><div className={`shop-product-art ${product.tone}`}><span>{product.badge}</span><Icon name="shopping" size={32} /></div><div className="shop-card-copy"><small>{product.category}</small><strong>{product.name}</strong><div><b>{product.price}</b><button type="button" className={savedProducts.includes(product.id) ? "saved" : ""} aria-label={`Save ${product.name}`} onClick={() => setSavedProducts((current) => current.includes(product.id) ? current.filter((id) => id !== product.id) : [...current, product.id])}><Icon name="bookmark" size={16} /></button></div><button className="shop-add-button" type="button" onClick={() => setCart((current) => current.includes(product.id) ? current : [...current, product.id])}>{cart.includes(product.id) ? "Added to cart" : "Add to cart"}</button></div></article>)}</div><p className="shop-note">Shopping is a local catalogue preview. Checkout and payments are not connected.</p></section>}
      {!needle && recent.length > 0 && <section className="explore-recent" aria-label="Recent searches"><div className="explore-section-heading"><h2>Recent searches</h2><button type="button" onClick={clearRecent}>Clear</button></div><div className="explore-chip-list">{recent.map((term) => <button type="button" key={term} onClick={() => { setQuery(term); recordSearch(term); }}>{term}</button>)}</div></section>}
    {!needle && topics.length > 0 && <section className="explore-topics" aria-label="Topics from available posts"><div className="explore-section-heading"><h2>Topics in posts</h2><span>From loaded captions</span></div><div className="explore-chip-list">{topics.map((tag) => <button type="button" key={tag} onClick={() => { setQuery(tag); recordSearch(tag); }}>{tag}</button>)}</div></section>}
    {(filter === "all" || filter === "people") && <section className="explore-results-section"><div className="explore-section-heading"><h2>People</h2><span>{peopleResults.length} found</span></div>
      {peopleResults.length ? <div className="explore-people-grid">{peopleResults.map((person) => <article className="explore-person-card" key={person.id}>
        <ProfileAvatarButton userId={person.id} name={person.name} initials={personInitials(person.name)} bg={person.bg} fg={person.fg} online={person.online} onOpenProfile={onOpenProfile} />
        <div className="explore-person-copy"><strong>{person.name}</strong><small>{person.status === "connected" ? "Connected" : person.status === "outgoing" ? "Request sent" : person.status === "incoming" ? "Wants to connect" : person.online ? "Online now" : "INChat member"}</small></div>
        {person.status === "available" && <button type="button" onClick={() => onConnect(person.id)}>Connect</button>}
      </article>)}</div> : <p className="explore-empty">No people match this search.</p>}
    </section>}
    {(filter === "all" || filter === "posts") && <section className="explore-results-section"><div className="explore-section-heading"><h2>Posts & Reels</h2><span>{postResults.length} found</span></div>
      {postResults.length ? <div className="explore-post-grid">{postResults.map((post) => <button className="explore-post-tile" type="button" key={post.id} onClick={() => onOpenPost(post.id, post.kind)} aria-label={`Open ${post.kind} by ${post.authorName}: ${post.caption || "No caption"}`}>
        {post.media?.mimeType.startsWith("image/") ? <img src={post.media.url} alt={post.caption || `Post by ${post.authorName}`} loading="lazy" /> : post.media?.mimeType.startsWith("video/") ? <video src={post.media.url} muted playsInline preload="metadata" /> : <span className="explore-text-tile">{post.caption || "Shared a thought"}</span>}
        <span className="explore-post-overlay"><strong>{post.authorName}</strong><small>{post.kind === "reel" ? "Reel" : "Post"} · ♥ {post.likeCount} · comments {post.commentCount}</small></span>
      </button>)}</div> : <p className="explore-empty">No posts match this search.</p>}
    </section>}
  </section>;
}
