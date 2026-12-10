// Everything the feed-style pages share: who is signed in, the people they can see, and what they can do.
import { createContext, useContext } from "react";
import type { Chat, ConnectionRequest, DirectoryUser, FeedComment, FeedPost, Page, StoryUpdate, User, UserNote } from "../../types";

export type FollowState = "self" | "following" | "requested" | "incoming" | "none";
export type CreateMode = "post" | "story" | "reel" | "templates";

export type Social = {
  user: User;
  username: string;
  avatarUrl: string;
  people: Map<string, DirectoryUser>;
  chats: Chat[];
  feed: FeedPost[];
  updates: StoryUpdate[];
  notes: UserNote[];
  requests: ConnectionRequest[];
  autoplay: boolean;
  loopReels: boolean;
  followState: (id: string) => FollowState;
  toggleFollow: (id: string) => Promise<void>;
  answerRequest: (id: number, accept: boolean) => Promise<void>;
  openPage: (page: Page) => void;
  openProfile: (id: string) => void;
  openPosts: (title: string, ids: string[], startId?: string, saved?: boolean) => void;
  openReel: (id: string) => void;
  openChat: (id: string) => void;
  openCreate: (mode: CreateMode, options?: { seconds?: number; audioUrl?: string; audioName?: string }) => void;
  openStory: (authorId: string) => void;
  react: (postId: string, action: "like" | "save" | "repost", active: boolean) => Promise<void>;
  comment: (postId: string, text: string, parentId?: string | null) => Promise<FeedComment>;
  loadComments: (postId: string) => Promise<FeedComment[]>;
  sharePost: (postId: string, chatId: string) => Promise<void>;
  updatePost: (postId: string, caption: string) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  sendText: (chatId: string, text: string) => Promise<void>;
  publishStory: (file: File | null, caption: string, audience: "all" | "close") => Promise<void>;
  viewStory: (id: string) => Promise<void>;
  deleteStory: (id: string) => Promise<boolean>;
  createPost: (kind: "post" | "reel", file: File | null, caption: string) => Promise<void>;
  createNote: (text: string) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
};

const SocialContext = createContext<Social | null>(null);
export const SocialProvider = SocialContext.Provider;

export function useSocial(): Social {
  const social = useContext(SocialContext);
  if (!social) throw new Error("This page must be opened inside INChat.");
  return social;
}

export const errorText = (cause: unknown, fallback = "Something went wrong. Try again.") => cause instanceof Error ? cause.message : fallback;

export function initialsOf(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

export function compact(count: number) {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(count);
}

/** "now", "5m", "3h", "2d", "6w": how long ago something happened. */
export function ago(value: string) {
  const seconds = Math.max(0, (Date.now() - Date.parse(value)) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604_800) return `${Math.floor(seconds / 86_400)}d`;
  return `${Math.floor(seconds / 604_800)}w`;
}

export function postDate(value: string) {
  if (Date.now() - Date.parse(value) < 604_800_000) {
    const text = ago(value);
    return text === "now" ? "Just now" : `${text} ago`;
  }
  return new Date(value).toLocaleDateString([], { day: "numeric", month: "long" });
}

const tones = [["#fde2ec", "#b4246b"], ["#e6e3ff", "#4d43c4"], ["#ffe8d6", "#b4541a"], ["#dff3ee", "#1f7a67"], ["#e2eefc", "#2566b0"], ["#f6e2fb", "#8a2fa3"]];

/** The round profile picture of anyone, at any size. */
export function Face({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const { user, avatarUrl } = useSocial();
  const image = id === user.id ? avatarUrl : "";
  const [bg, fg] = tones[[...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % tones.length];
  return <span className="so-face" style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
    {image ? <img src={image} alt="" /> : initialsOf(name)}
  </span>;
}

export function FaceButton({ id, name, size = 40, onClick }: { id: string; name: string; size?: number; onClick?: () => void }) {
  const { openProfile } = useSocial();
  return <button type="button" className="so-face-button" aria-label={`Open ${name}'s profile`} onClick={onClick ?? (() => openProfile(id))}><Face id={id} name={name} size={size} /></button>;
}

export function FollowButton({ id, name, className = "" }: { id: string; name: string; className?: string }) {
  const { followState, toggleFollow, requests, answerRequest } = useSocial();
  const state = followState(id);
  if (state === "self") return null;
  const request = requests.find((item) => item.senderId === id);
  const label = state === "following" ? "Following" : state === "requested" ? "Requested" : state === "incoming" ? "Confirm" : "Follow";
  return <button type="button" className={`so-follow${state === "following" || state === "requested" ? " is-quiet" : ""} ${className}`} disabled={state === "requested"}
    aria-label={`${label === "Following" ? "Unfollow" : label} ${name}`}
    onClick={(event) => { event.stopPropagation(); void (state === "incoming" && request ? answerRequest(request.id, true) : toggleFollow(id)); }}>{label}</button>;
}
