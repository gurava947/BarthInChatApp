// Everything the feed-style pages share: who is signed in, the people they can see, and what they can do.
import { createContext, createElement, useContext, useRef, type ReactNode } from "react";
import { t } from "../../i18n";
import { useFace } from "../../utils/faces";
import { toneOf } from "../../utils/tone";
import { shortText } from "../../utils/shortText";
import type { Ring } from "../../utils/progress";
import { Glyph } from "./Glyph";
import { photoCopy } from "../../utils/speed";
import type { Chat, ConnectionRequest, DirectoryUser, FeedComment, FeedPost, FollowRelation, Page, StoryUpdate, User, UserNote } from "../../types";
import { initials } from "../../utils/initials";
import { dateText } from "../../utils/listTime";
import { getPrefs } from "../../utils/prefs";
import type { HistoryKind } from "../../utils/history";

export type FollowState = "self" | "following" | "requested" | "incoming" | "none";
export type CreateMode = "post" | "story" | "reel" | "templates";

export type Social = {
  user: User;
  /** This account runs INChat. */
  admin: boolean;
  username: string;
  /** The number on one's own profile; "" when there is none. */
  phone: string;
  avatarUrl: string;
  people: Map<string, DirectoryUser>;
  chats: Chat[];
  feed: FeedPost[];
  updates: StoryUpdate[];
  notes: UserNote[];
  requests: ConnectionRequest[];
  /** Who follows whom; `followState` reads it. */
  following: FollowRelation[];
  autoplay: boolean;
  loopReels: boolean;
  followState: (id: string) => FollowState;
  toggleFollow: (id: string) => Promise<void>;
  /** Asks someone to connect. */
  connect: (id: string) => Promise<void>;
  answerRequest: (id: number, accept: boolean) => Promise<void>;
  openPage: (page: Page) => void;
  openProfile: (id: string) => void;
  openPosts: (title: string, ids: string[], startId?: string) => void;
  openReel: (id: string) => void;
  /** Opens a post or reel that was sent in a chat; Back returns to that place in the chat. */
  openShared: (post: { id: string; kind: "post" | "reel" }) => Promise<void>;
  /** Opens Explore with these words, such as a #tag. */
  openSearch: (words: string) => void;
  /** When the oldest post is from that is loaded without a gap; "" when there are no older ones. */
  feedEnd: string;
  loadOlderPosts: (authorId?: string) => Promise<boolean>;
  loadPost: (postId: string) => Promise<boolean>;
  /** A page of one part of the history; its posts are in `feed` afterwards. */
  loadHistory: (list: HistoryKind, from: number) => Promise<{ ids: string[]; next: number | null }>;
  /** What was watched: one post, or all of it once that is confirmed. False when it was not. */
  clearHistory: (postId?: string) => Promise<boolean>;
  openChat: (id: string) => void;
  openCreate: (mode: CreateMode, options?: { seconds?: number; audioUrl?: string; audioName?: string }) => void;
  openStory: (authorId: string) => void;
  react: (postId: string, action: "like" | "save" | "repost", active: boolean) => Promise<void>;
  comment: (postId: string, text: string, parentId?: string | null) => Promise<FeedComment>;
  /** Its replies go with it. */
  deleteComment: (postId: string, commentId: string) => Promise<void>;
  loadComments: (postId: string) => Promise<FeedComment[]>;
  sharePost: (postId: string, chatId: string) => Promise<void>;
  updatePost: (postId: string, caption: string) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  sendText: (chatId: string, text: string) => Promise<void>;
  /** `ring`: a progress ring already on the screen, which the upload fills from `from` on. */
  publishStory: (file: File | null, caption: string, audience: "all" | "close", ring?: Ring, from?: number) => Promise<void>;
  viewStory: (id: string) => Promise<void>;
  deleteStory: (id: string) => Promise<boolean>;
  /** Several photos make one post to swipe through. */
  createPost: (kind: "post" | "reel", file: File | File[] | null, caption: string, ring?: Ring, from?: number) => Promise<void>;
  createNote: (text: string) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
};

const SocialContext = createContext<Social | null>(null);
const lists = ["feed", "feedEnd", "chats", "updates", "notes"] as const;
/** Everything but the long lists: a post card needs this much, and does not change when another post is liked. */
export type SocialCore = Omit<Social, (typeof lists)[number]>;
const CoreContext = createContext<SocialCore | null>(null);

type Call = (...args: unknown[]) => unknown;
/**
 * Hands the pages one object that changes only when the data in it does. The app is drawn again for many small reasons (a
 * toast, a typing friend, a second of a call); without this every post, story and row on the page was drawn again too.
 * Its functions keep their identity and always run the newest version.
 */
export function SocialProvider({ value, children }: { value: Social; children: ReactNode }) {
  const live = useRef(value);
  live.current = value;
  const calls = useRef<Record<string, Call>>({});
  const shown = useRef<Social | null>(null);
  const core = useRef<SocialCore | null>(null);
  const before = shown.current as Record<string, unknown> | null;
  const now = value as unknown as Record<string, unknown>;
  const changed = Object.keys(now).filter((key) => typeof now[key] !== "function" && now[key] !== before?.[key]);
  if (!before || changed.length) {
    shown.current = Object.fromEntries(Object.entries(now).map(([key, item]) => [key, typeof item === "function"
      ? calls.current[key] ??= (...args: unknown[]) => (live.current as unknown as Record<string, Call>)[key](...args)
      : item])) as unknown as Social;
    if (!core.current || changed.some((key) => !(lists as readonly string[]).includes(key))) {
      core.current = Object.fromEntries(Object.entries(shown.current).filter(([key]) => !(lists as readonly string[]).includes(key))) as unknown as SocialCore;
    }
  }
  return createElement(SocialContext.Provider, { value: shown.current }, createElement(CoreContext.Provider, { value: core.current }, children));
}

export function useSocialCore(): SocialCore {
  const social = useContext(CoreContext);
  if (!social) throw new Error(t("This page must be opened inside INChat."));
  return social;
}

export function useSocial(): Social {
  const social = useContext(SocialContext);
  if (!social) throw new Error(t("This page must be opened inside INChat."));
  return social;
}

export const errorText = (cause: unknown, fallback = t("Something went wrong. Try again.")) => shortText(cause instanceof Error ? cause.message : fallback);

export { initials as initialsOf };

export function compact(count: number) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(count);
}

/** "now", "5m", "3h", "2d", "6w": how long ago something happened. */
export function ago(value: string) {
  const seconds = Math.max(0, (Date.now() - Date.parse(value)) / 1000);
  if (seconds < 60) return t("now");
  if (seconds < 3600) return t("{count}m", { count: Math.floor(seconds / 60) });
  if (seconds < 86_400) return t("{count}h", { count: Math.floor(seconds / 3600) });
  if (seconds < 604_800) return t("{count}d", { count: Math.floor(seconds / 86_400) });
  return t("{count}w", { count: Math.floor(seconds / 604_800) });
}

export function postDate(value: string) {
  if (Date.now() - Date.parse(value) < 604_800_000) {
    const text = ago(value);
    return text === t("now") ? t("Just now") : t("{time} ago", { time: text });
  }
  return dateText(new Date(value), { day: "numeric", month: "long" }, getPrefs().language);
}

/** The round profile picture of anyone, at any size. */
export function Face({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const image = useFace(id);
  return <span className="so-face" data-tone={image ? undefined : toneOf(id)} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
    {image ? <img src={photoCopy(image, size)} alt="" decoding="async" /> : toneOf(id) === "saved" ? <Glyph name="save" size={Math.round(size * 0.44)} /> : initials(name)}
  </span>;
}

export function FaceButton({ id, name, size = 40, onClick }: { id: string; name: string; size?: number; onClick?: () => void }) {
  const { openProfile } = useSocialCore();
  return <button type="button" className="so-face-button" aria-label={t("Open {name}'s profile", { name })} onClick={onClick ?? (() => openProfile(id))}><Face id={id} name={name} size={size} /></button>;
}

export function FollowButton({ id, name, className = "" }: { id: string; name: string; className?: string }) {
  const { followState, toggleFollow, requests, answerRequest } = useSocialCore();
  const state = followState(id);
  if (state === "self") return null;
  const request = requests.find((item) => item.senderId === id);
  const label = state === "following" ? "Following" : state === "requested" ? "Requested" : state === "incoming" ? "Accept" : "Follow";
  const spoken = state === "following" ? "Unfollow {name}" : state === "requested" ? "Requested {name}" : state === "incoming" ? "Accept {name}" : "Follow {name}";
  return <button type="button" className={`so-follow${state === "following" || state === "requested" ? " is-quiet" : ""} ${className}`} disabled={state === "requested"}
    aria-label={t(spoken, { name })}
    onClick={(event) => { event.stopPropagation(); void (state === "incoming" && request ? answerRequest(request.id, true) : toggleFollow(id)); }}>{t(label)}</button>;
}
