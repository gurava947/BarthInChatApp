import type { BootstrapData, FeedPlace, FeedPost } from "../types";

/** The newest posts from a refresh, with the older ones that were loaded on the way down still below them. */
export function withOlderPosts(current: Pick<BootstrapData, "feed" | "feedNext">, fresh: FeedPost[], next: FeedPlace | null): Pick<BootstrapData, "feed" | "feedNext"> {
  if (!next) return { feed: fresh, feedNext: null };
  const have = new Set(fresh.map((post) => post.id));
  const older = current.feed.filter((post) => !have.has(post.id) && post.createdAt < next.before);
  // The pages below still join on when the two lists share a post; otherwise more than a hundred new ones came between.
  const joined = current.feed.some((post) => have.has(post.id)) && (!current.feedNext || current.feedNext.before < next.before);
  return { feed: [...fresh, ...older], feedNext: joined && current.feedNext !== undefined ? current.feedNext : next };
}
