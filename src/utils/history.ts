// The lists of the History page, put together from what this phone has loaded and what the server says.
import type { FeedPost } from "../types";

export const historyKinds = ["watched", "saved", "liked", "top", "hd", "interested", "notInterested"] as const;
export type HistoryKind = (typeof historyKinds)[number];

const isVideo = (post: FeedPost) => Boolean(post.media?.mimeType.startsWith("video/"));
/** 720 lines or more, whichever way the video is held. */
export const isHd = ({ media }: FeedPost) => Math.min(media?.width ?? 0, media?.height ?? 0) >= 720;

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
    case "hd": return withLocal((post) => isVideo(post) && (known.has(post.id) || isHd(post))).sort((one, two) => two.createdAt.localeCompare(one.createdAt));
    default: return pick([...lists[kind]].reverse());
  }
}
