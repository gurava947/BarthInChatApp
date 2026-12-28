import { t } from "../../i18n";
// Home: stories on top, then everyone's posts and reels.
import { Logo } from "../Brand/Logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "../Social/Glyph";
import { PostCard } from "../Social/PostCard";
import { MoreBelow } from "../Social/MoreBelow";
import { StoriesRow } from "../Social/Stories";
import { PullToRefresh } from "../Social/usePull";
import { useSocial } from "../Social/context";
import { useExtras } from "../../services/extras";

const firstPosts = 6;

export function HomePage({ hasNews }: { hasNews: boolean }) {
  const { user, feed, feedEnd, followState, people, openCreate, openPage, refresh, loadOlderPosts } = useSocial();
  // A few posts are drawn at first and more on the way down: a hundred at once make a phone wait.
  const [drawn, setDrawn] = useState(firstPosts);
  const extras = useExtras();
  const header = useRef<HTMLElement>(null);
  const [answered, setAnswered] = useState(false);
  const posts = useMemo(() => {
    const hidden = new Set(extras.notInterested);
    return feed.filter((post) => (post.authorId === user.id || !hidden.has(post.id)) && post.createdAt >= feedEnd);
  }, [feed, feedEnd, user.id, extras.notInterested]);
  const more = () => {
    if (drawn < posts.length) setDrawn(Math.min(posts.length, drawn + 8));
    else if (feedEnd) void loadOlderPosts().catch(() => undefined);
  };
  const onAnswered = useCallback(() => setAnswered(true), []);
  // Ask once, on the first suggested post the person has not rated yet.
  const askId = answered ? "" : posts.find((post) => followState(post.authorId) === "none" && people.get(post.authorId)?.status !== "connected" && !extras.interested.includes(post.id))?.id ?? "";

  // The bar slides away while reading down and comes back on the way up.
  useEffect(() => {
    const bar = header.current;
    const page = bar?.closest<HTMLElement>(".main-content");
    if (!bar || !page) return;
    let last = page.scrollTop;
    const onScroll = () => {
      const top = page.scrollTop;
      if (Math.abs(top - last) < 6) return;
      bar.classList.toggle("is-away", top > last && top > 60);
      last = top;
    };
    page.addEventListener("scroll", onScroll, { passive: true });
    return () => page.removeEventListener("scroll", onScroll);
  }, []);

  return <section className="so-page so-home" aria-label={t("Home")}>
    <header className="so-bar so-home-bar" ref={header}>
      <button type="button" className="so-icon" aria-label={t("Create")} onClick={() => openCreate("post")}><Glyph name="plus" size={26} /></button>
      <h1 className="so-wordmark"><Logo height={30} />INChat</h1>
      <button type="button" className="so-icon" aria-label={hasNews ? t("Notifications, new") : t("Notifications")} onClick={() => openPage("Notifications")}><Glyph name="heart" size={26} />{hasNews && <i className="so-dot" />}</button>
    </header>
    <PullToRefresh onRefresh={refresh} />
    <StoriesRow />
    <div className="so-feed" aria-label={t("Posts")}>
      {posts.slice(0, drawn).map((post) => <PostCard key={post.id} post={post} askInterest={post.id === askId} onAnswered={onAnswered} />)}
      {drawn < posts.length || feedEnd ? <MoreBelow onNear={more} /> : posts.length
        ? <div className="so-feed-end"><span><Glyph name="check" size={30} /></span><strong>{t("You're all caught up")}</strong><p>{t("You have seen every post for now.")}</p></div>
        : <div className="so-empty"><span><Glyph name="gallery" size={34} /></span><strong>{t("No posts yet")}</strong><p>{t("Share a photo or a thought to start your feed.")}</p><button type="button" className="so-primary" onClick={() => openCreate("post")}>{t("Create your first post")}</button></div>}
    </div>
  </section>;
}
