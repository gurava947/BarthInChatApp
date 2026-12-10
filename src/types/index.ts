export type Page = "Home" | "Posts" | "Notifications" | "Chats" | "Contacts" | "Reels" | "Calls" | "Settings" | "Profile" | "Explore";

type ChatThemeTile = 1 | 2 | 3 | 4;
type BubbleThemeCategory = "featured" | "nature" | "live" | "minimal" | "doodle";
type WallpaperThemeCategory = "featured" | "nature" | "live" | "vibrant" | "gradient" | "colour";
export type ChatBubbleTheme = `${BubbleThemeCategory}-${ChatThemeTile}`;
export type ChatWallpaperTheme = "none" | `${WallpaperThemeCategory}-${ChatThemeTile}`;
export type ChatTheme = { bubble: ChatBubbleTheme; wallpaper: ChatWallpaperTheme };

export type IconName =
  | "search" | "camera" | "more" | "plus" | "chat" | "updates" | "movie"
  | "call" | "callEnd" | "settings" | "video" | "videoOff" | "back" | "send" | "attach" | "smile"
  | "user" | "lock" | "bell" | "palette" | "storage" | "chevron" | "play"
  | "heart" | "eye" | "missed" | "close" | "check" | "phone-out" | "mic" | "micOff"
  | "flipCamera" | "volumeUp" | "volumeOff" | "minimize" | "moreVertical"
  | "noiseSuppression" | "touchUp" | "location" | "poll" | "event" | "image" | "contact" | "document" | "ai"
  | "repost" | "bookmark" | "edit" | "delete" | "share" | "link" | "pause" | "shopping"
  | "reply" | "pin" | "mute" | "archive" | "forward" | "copy"
  | "sun" | "moon" | "group" | "folder" | "devices" | "power" | "report" | "block" | "calendar" | "clear" | "keyboard" | "backspace" | "qr" | "checkAll" | "invite" | "sort" | "contacts" | "down";

export type MediaFile = { id: string; name: string; mimeType: string; sizeBytes: number; url: string };
export type MessageKind = "text" | "media" | "contact" | "poll" | "event" | "location" | "feed";
export type PollOption = { id: number; text: string; votes: number; selected: boolean };
export type PollPayload = {
  id: number;
  question: string;
  options: PollOption[];
  totalVotes: number;
  expiresAt: string | null;
};
export type EventPayload = {
  id: number;
  title: string;
  startsAt: string;
  place: string;
  description: string;
  rsvpCount: number;
  myRsvp: "going" | "interested" | "not_going" | null;
};
export type MessagePayload =
  | { kind: "text" }
  | { kind: "media"; files: MediaFile[] }
  | { kind: "contact"; contact: { id: string; name: string; email: string } | null }
  | { kind: "feed"; post: { id: string; kind: "post" | "reel"; authorName: string; caption: string; media: MediaFile | null } | null }
  | { kind: "poll"; poll: PollPayload }
  | { kind: "event"; event: EventPayload }
  | { kind: "location"; latitude: number | null; longitude: number | null; accuracy: number | null; liveShareId?: string; expiresAt?: string | null };
export type MessagePayloadInput =
  | { mediaIds: string[] }
  | { contactId: string }
  | { postId: string }
  | { question: string; options: string[] }
  | { title: string; startsAt: string; place: string; description: string }
  | { latitude: number; longitude: number; accuracy: number | null; consent?: true; liveShareId?: string; expiresAt?: string };
export type Message = {
  id: number;
  author: "me" | "them";
  text: string;
  time: string;
  createdAt: string;
  kind: MessageKind;
  payload?: MessagePayload;
  reactions?: { emoji: string; count: number; mine: boolean }[];
  editedAt?: string | null;
  pinned?: boolean;
  forwardedFrom?: string | null;
  senderName?: string | null;
  replyTo?: { id: number; authorName: string; text: string } | null;
};
export type PrivacySettings = { lastSeen: boolean; readReceipts: boolean; typing: boolean; privateAccount: boolean };
export type SavedCollection = { id: string; name: string; postIds: string[] };
/** Account-level lists, kept on the server so they follow the account to every device. */
export type AccountExtras = {
  closeFriends: string[];
  hideStoryFrom: string[];
  hiddenWords: string[];
  restricted: string[];
  favorites: string[];
  notInterested: string[];
  interested: string[];
  collections: SavedCollection[];
};
export type ArchivedStory = { id: string; body: string; hadMedia: boolean; audience: "all" | "close"; createdAt: string };
export type StorageUsage = { photos: number; videos: number; voice: number; files: number };

export type Chat = {
  id: string;
  name: string;
  email: string;
  initials: string;
  preview: string;
  time: string;
  unread: number;
  lastReadMessageId?: number;
  lastReadAt?: string | null;
  peerLastReadMessageId?: number;
  peerLastReadAt?: string | null;
  hasMoreMessages?: boolean;
  bg: string;
  fg: string;
  online?: boolean;
  lastSeenAt?: string | null;
  muted?: boolean;
  pinned?: boolean;
  archived?: boolean;
  disappearSeconds?: number;
  presenceHidden?: boolean;
  blocked?: boolean;
  unavailable?: boolean;
  group?: { kind: "group" | "saved"; ownerId: string; members: { id: string; name: string }[] };
  messages: Message[];
};

export type DirectoryUser = {
  id: string;
  email: string;
  name: string;
  initials: string;
  bg: string;
  fg: string;
  online: boolean;
  lastSeenAt?: string | null;
  status: "available" | "outgoing" | "incoming" | "connected";
  /** A private account this person cannot see posts of yet. */
  private?: boolean;
};
export type NotificationItem = {
  id: string;
  type: "like" | "repost" | "comment" | "reply" | "follow" | "accepted";
  actorId: string;
  actorName: string;
  postId?: string;
  postKind?: "post" | "reel";
  caption?: string;
  text?: string;
  media: MediaFile | null;
  createdAt: string;
};
export type ProfileInfo = {
  posts: number;
  followerCount: number;
  followingCount: number;
  followers: { id: string; name: string }[];
  following: { id: string; name: string }[];
  repostedIds: string[];
  private: boolean;
  visible: boolean;
};
export type ConnectionRequest = {
  id: number;
  senderId: string;
  senderName: string;
  senderEmail: string;
  createdAt: string;
};
export type FollowRelation = {
  followeeId: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
};
export type User = { id: string; email: string; name: string; createdAt: string };
export type FeedPost = {
  id: string;
  authorId: string;
  authorName: string;
  kind: "post" | "reel";
  media: MediaFile | null;
  caption: string;
  createdAt: string;
  likeCount: number;
  commentCount: number;
  repostCount: number;
  liked: boolean;
  saved: boolean;
  reposted: boolean;
  connectionStatus?: DirectoryUser["status"] | "self";
  comments?: FeedComment[];
};
export type FeedComment = { id: string; authorId: string; authorName: string; text: string; createdAt: string; parentId?: string | null };
export type StoryUpdate = {
  id: string;
  authorId: string;
  authorName: string;
  initials?: string;
  media: MediaFile | null;
  caption: string;
  createdAt: string;
  expiresAt: string;
  viewed?: boolean;
  audience?: "all" | "close";
};
export type UserNote = {
  id: string;
  authorId: string;
  authorName: string;
  initials?: string;
  text: string;
  createdAt: string;
  expiresAt: string;
};
export type ChatPreference = { contactId: string; theme: ChatTheme };
export type LiveLocationShare = {
  id: string;
  senderId: string;
  recipientId: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  createdAt: string;
  updatedAt: string | null;
  expiresAt: string;
};
export type CallEntry = {
  id: number;
  contactId: string;
  name: string;
  initials: string;
  bg: string;
  fg: string;
  kind: "voice" | "video";
  direction: "incoming" | "outgoing";
  status: "ringing" | "active" | "completed" | "missed" | "declined" | "cancelled" | "failed";
  durationSeconds: number;
  time: string;
  createdAt: string;
  endedAt: string | null;
};
export type StorageInfo = {
  databaseBytes: number;
  mediaBytes?: number;
  mediaFiles?: number;
  users: number;
  messages: number;
  calls: number;
  connections: number;
  pendingRequests: number;
  posts?: number;
  reels?: number;
  stories?: number;
  notes?: number;
};
export type BootstrapData = {
  user: User;
  chats: Chat[];
  calls: CallEntry[];
  directory: DirectoryUser[];
  incomingRequests: ConnectionRequest[];
  following: FollowRelation[];
  storage: StorageInfo;
  feed: FeedPost[];
  updates: StoryUpdate[];
  notes: UserNote[];
  chatPreferences: ChatPreference[];
  locationShares: LiveLocationShare[];
};
