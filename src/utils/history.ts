// The lists of the History page, put together from what this phone has loaded and what the server says.
import type { FeedPost } from "../types";

export const historyKinds = ["watched", "saved", "liked", "top", "interested", "notInterested"] as const;
export type HistoryKind = (typeof historyKinds)[number];
/** The stories have a list of their own: they are not posts. */
export type HistoryPart = HistoryKind | "archive";
/** The part the History page opens with: the last one, or the one a button elsewhere leads to. */
export const historyAt: { part: HistoryPart } = { part: "watched" };

const isVideo = (post: FeedPost) => Boolean(post.media?.mimeType.startsWith("video/"));

/**
 * The posts of one list. `ids`: the server's, in its order; `seen`: watched on this phone since it was opened, the latest first.
 * What was saved, liked or marked a moment ago is there at once, and what was taken back has gone at once.
 */
export function historyOf(kind: HistoryKind, ids: string[], feed: FeedPost[], lists: { interested: string[]; notInterested: string[] }, seen: string[]): FeedPost[] {
  const byId = new Map(feed.map((post) => [post.id, post]));
  const known = new Set(ids);
  const pick = (wanted: string[]) => [...new Set(wanted)].flatMap((id) => byId.get(id) ?? []);
  /** Those of this phone the server's list does not have yet come first. */
  const withLocal = (fits: (post: FeedPost) => boolean) => [...feed.filter((post) => fits(post) && !known.has(post.id)), ...pick(ids).filter(fits)];
  switch (kind) {
    case "watched": return pick([...seen, ...ids]);
    case "saved": return withLocal((post) => post.saved);
    case "liked": return withLocal((post) => post.liked && isVideo(post));
    case "top": return withLocal((post) => post.likeCount > 0 && isVideo(post)).sort((one, two) => two.likeCount - one.likeCount || two.createdAt.localeCompare(one.createdAt));
    default: return pick([...lists[kind]].reverse());
  }
}
