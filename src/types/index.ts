export type Page = "Home" | "Posts" | "Notifications" | "Chats" | "Contacts" | "Reels" | "Calls" | "Settings" | "Profile" | "Explore" | "History";

type ChatThemeTile = 1 | 2 | 3 | 4;
type BubbleThemeCategory = "featured" | "nature" | "live" | "minimal" | "doodle";
type WallpaperThemeCategory = "featured" | "nature" | "live" | "vibrant" | "gradient" | "colour";
/** One of the app's themes, or a bubble style of its own. */
export type ChatBubbleTheme = "app" | `app-${string}` | `${BubbleThemeCategory}-${ChatThemeTile}`;
/** A ready wallpaper, or one's own photo or colour. */
export type ChatWallpaperTheme = "none" | `app-${string}` | `scene-${number}` | `pattern-${string}` | `photo-${string}` | `hex-${string}` | `mix-${string}` | `${WallpaperThemeCategory}-${ChatThemeTile}`;
export type ChatTheme = { bubble: ChatBubbleTheme; wallpaper: ChatWallpaperTheme; blur?: boolean; motion?: boolean };

export type IconName =
  | "search" | "camera" | "more" | "plus" | "chat" | "updates" | "movie"
  | "call" | "callEnd" | "settings" | "video" | "videoOff" | "back" | "send" | "attach" | "smile"
  | "user" | "lock" | "lockOpen" | "bell" | "palette" | "storage" | "chevron" | "play"
  | "heart" | "eye" | "missed" | "close" | "check" | "phone-out" | "mic" | "micOff"
  | "flipCamera" | "volumeUp" | "volumeOff" | "minimize" | "moreVertical"
  | "noiseSuppression" | "touchUp" | "location" | "poll" | "event" | "image" | "contact" | "document" | "ai"
  | "repost" | "bookmark" | "edit" | "delete" | "share" | "link" | "pause" | "shopping"
  | "reply" | "pin" | "mute" | "archive" | "forward" | "copy"
  | "sun" | "moon" | "group" | "folder" | "devices" | "power" | "report" | "block" | "calendar" | "clear" | "keyboard" | "backspace" | "qr" | "checkAll" | "invite" | "sort" | "contacts" | "down"
  | "eyeOff" | "mail" | "shield" | "key" | "fingerprint" | "logout" | "scan" | "phone" | "computer" | "history" | "wallpaper" | "blur" | "motion" | "shuffle" | "dropper" | "download" | "drag" | "help" | "language" | "sticker" | "cake" | "accounts" | "flash" | "chart" | "refresh" | "tune" | "at" | "public" | "timer" | "swipe" | "star" | "undo" | "warning" | "findPerson" | "dialpad" | "gif" | "contrast";

/** The away message that answers for the account (Settings › My account › Chat automation). */
export type Automation = { enabled: boolean; message: string; mode: "always" | "daily" | "period"; from: string; to: string; zone: string; startsAt: string; endsAt: string; due: boolean; limit: number };

/** One place this account is signed in. */
export type Device = { id: string; name: string; place: string; phone: boolean; linked: boolean; confirmed: boolean; calls: boolean; current: boolean; createdAt: string; seenAt: string };
export type DeviceList = { devices: Device[]; unusedDays: number };

export type MediaFile = { id: string; name: string; mimeType: string; sizeBytes: number; url: string; /** A picture's size in pixels, as its sender measured it. */ width?: number; height?: number; /** The copies of this video that the server has: 0 is a still picture, 240, 480 and 720 lighter videos. */ copies?: number[]; /** A file of an encrypted chat: how to open it, and a tiny picture to show meanwhile. */ sealed?: SealedFile; /** An opened picture of a sealed video, for the chat. */ still?: string };
/** What only the people of the chat know about an encrypted file. `small`: a lighter copy made by the sender's device. */
export type SealedFile = { key: string; thumb?: string; width?: number; height?: number; small?: { id: string; key: string; mimeType: string } };
/** Where a file that a device keeps came from: a chat, a story or post, or a profile photo (Settings › Storage usage). */
export type StoragePlace = { kind: "private" | "group" | "story" | "profile"; type: "photo" | "sticker" | "voice" | "video" | "file"; chatId?: string; chatName?: string };
export type MessageKind = "text" | "media" | "contact" | "poll" | "event" | "location" | "feed" | "notice";
export type Person = { id: string; name: string };
export type PollOption = { id: number; text: string; votes: number; selected: boolean; voters?: Person[] };
export type PollPayload = {
  id: number;
  question: string;
  options: PollOption[];
  totalVotes: number;
  expiresAt: string | null;
  multiple?: boolean;
};
export type EventPayload = {
  id: number;
  title: string;
  startsAt: string;
  endsAt?: string | null;
  place: string;
  description: string;
  rsvpCount: number;
  myRsvp: EventReply | null;
  /** A drawn cover, or a photo from the person's device. */
  cover?: string | null;
  coverMedia?: MediaFile | null;
  call?: "voice" | "video" | null;
  remindMinutes?: number | null;
  guests?: boolean;
  going?: Person[];
  maybe?: Person[];
};
export type EventReply = "going" | "interested" | "not_going";
export type SharedContact = { id: string; name: string };
export type EventDraft = {
  title: string; startsAt: string; endsAt?: string; place: string; description: string;
  cover?: string; coverMediaId?: string; call?: "voice" | "video"; remindMinutes?: number; guests?: boolean;
};
export type MessagePayload =
  | { kind: "text" }
  | { kind: "media"; files: MediaFile[]; transcript?: string; /** A photo that opens one time: no files come with it. */ once?: { opened: boolean } }
  | { kind: "contact"; contact: SharedContact | null; contacts?: SharedContact[] }
  | { kind: "feed"; post: { id: string; kind: "post" | "reel"; authorName: string; caption: string; media: MediaFile | null } | null }
  | { kind: "poll"; poll: PollPayload }
  | { kind: "event"; event: EventPayload }
  | { kind: "location"; latitude: number | null; longitude: number | null; accuracy: number | null; liveShareId?: string; expiresAt?: string | null; label?: string }
  | { kind: "notice"; notice: string };
/** A message that waits for its time. `failed`: its time came, and it could not be sent. */
export type ScheduledMessage = { id: string; chatId: string; text: string; sendAt: string; failed: boolean; /** Of an encrypted chat: opened on this device. */ sealed?: { algorithm: string; ciphertext: string; session_id: string }; /** Someone's devices or the group changed: it has to be sent again. */ again?: boolean };
export type MessagePayloadInput =
  | { mediaIds: string[]; transcript?: string; once?: true }
  | { contactId: string }
  | { contactIds: string[] }
  | { postId: string }
  | { question: string; options: string[]; multiple?: boolean }
  | EventDraft
  | { latitude: number; longitude: number; accuracy: number | null; consent?: true; liveShareId?: string; expiresAt?: string; label?: string };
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
  /** The sender marked the photos and videos in it as 18+. */
  adult?: boolean;
  /** An away message that chat automation sent for the author. */
  automatic?: boolean;
  /** It came encrypted. */
  sealed?: boolean;
  /** Why an encrypted chat does not show this message, or shows it with a warning (docs/e2ee.md). */
  problem?: "waiting" | "changed" | "replayed" | "untrusted" | "restored" | "plain" | "notes";
  forwardedFrom?: string | null;
  forwardedId?: string | null;
  senderName?: string | null;
  senderId?: string | null;
  /** The id this device gave the message before the server saved it. */
  clientId?: string | null;
  /** Still on its way from this device, or waiting because it could not be sent. */
  sending?: "queued" | "failed";
  /** Upload progress of a file being sent, from 0 to 1. */
  progress?: number;
  /** Why it could not be sent. */
  error?: string;
  replyTo?: { id: number; authorName: string; authorId?: string; text: string } | null;
};
export type PrivacyRule = "lastSeen" | "photo" | "bio" | "birthday" | "phone" | "forwards" | "calls" | "groups" | "messages" | "email" | "findByPhone";
export type PrivacyChoice = "everyone" | "contacts" | "common" | "nobody";
export type PrivacySettings = { lastSeen: boolean; readReceipts: boolean; typing: boolean; privateAccount: boolean; who: Record<PrivacyRule, { to: PrivacyChoice; always: string[]; never: string[] }> };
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
  initials: string;
  preview: string;
  time: string;
  unread: number;
  lastReadMessageId?: number;
  lastReadAt?: string | null;
  peerLastReadMessageId?: number;
  /** The newest of my messages that has reached the other person's device. */
  peerDeliveredMessageId?: number;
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
  /** When the timer was set: messages sent from then on disappear. */
  disappearSince?: string;
  presenceHidden?: boolean;
  lastMessageAt?: string | null;
  avatarUrl?: string;
  username?: string;
  bio?: string;
  blocked?: boolean;
  unavailable?: boolean;
  /** The other person is the admin of INChat. */
  admin?: boolean;
  /** The admin opened this chat without asking, so it takes no calls. */
  messagesOnly?: boolean;
  group?: { kind: "group" | "saved"; ownerId: string; /** What everyone may do, or only admins. */ rules?: { write: "everyone" | "admins"; media: "everyone" | "admins"; add: "everyone" | "admins" };
    members: { id: string; name: string; /** What an admin may do (utils/groupRights.ts); nothing here for a member. */ admin?: string[] }[] };
  /** Encrypted from the message after `after` on; `ready`: everyone in it can be written to that way. */
  sealed?: { on: boolean; after: number; ready: boolean; /** When it turned encrypted, as the server noted it. */ since?: string;
    /** Somebody turned it off. */ off?: boolean; /** See e2ee/marks.ts. */ marks?: number[];
    /** The sealed messages in which it was turned off. */ offs?: { id: number; by: string; createdAt: string; sealed: { algorithm: string; ciphertext: string; session_id: string } }[] };
  messages: Message[];
};

export type DirectoryUser = {
  id: string;
  name: string;
  initials: string;
  bg: string;
  fg: string;
  online: boolean;
  lastSeenAt?: string | null;
  status: "available" | "outgoing" | "incoming" | "connected";
  /** How many friends are shared with this person. */
  mutual?: number;
  /** Found through phone contacts: "mine" is in this person's, "theirs" has this person in theirs. */
  contact?: "" | "mine" | "theirs";
  /** A private account this person cannot see posts of yet. */
  private?: boolean;
  avatarUrl?: string;
  username?: string;
  bio?: string;
  pronouns?: string;
} & ProfileLook;
/** A shared chat folder: its groups, which the person opening the link may join. */
export type FolderInvite = { code: string; name: string; icon: string; color: string; mine: boolean; from: string; groups: { id: string; name: string; members: number; joined: boolean }[] };
/** What each person chose for how they look to others; birthday and phone only when their privacy rules allow. */
export type ProfileLook = { nameColor?: string; coverColor?: string; replyIcon?: string; birthday?: string; phone?: string };
export type NotificationItem = {
  id: string;
  type: "like" | "repost" | "comment" | "reply" | "mention" | "follow" | "accepted";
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
  /** The personal channel on the profile; empty when it is not set or its owner keeps their bio from this person. */
  channelTitle?: string;
  channelUrl?: string;
};
export type ConnectionRequest = {
  id: number;
  senderId: string;
  senderName: string;
  senderUsername?: string;
  createdAt: string;
};
export type FollowRelation = {
  followeeId: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
};
export type User = { id: string; email: string; name: string; createdAt: string; username?: string; bio?: string; pronouns?: string; avatarUrl?: string; /** Runs INChat (server/admin.mjs). */ admin?: boolean } & ProfileLook;
export type ProfileFields = { username: string; bio: string; pronouns: string; avatarUrl: string };
export type TwoFactorStatus = {
  method: "app" | "supabase" | null;
  codesLeft: number;
  recoveryAt: string | null;
  trusted: { id: string; agent: string; createdAt: string; expiresAt: string; current: boolean }[];
  /** Fingerprints and faces that can take the place of the code. */
  passkeys?: { id: string; name: string; createdAt: string; usedAt: string | null }[];
};
export type FeedPost = {
  id: string;
  authorId: string;
  authorName: string;
  kind: "post" | "reel";
  media: MediaFile | null;
  /** All photos of a post that has more than one; the first is `media` too. */
  gallery?: MediaFile[];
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
  databaseBytes?: number;
  mediaBytes?: number;
  mediaFiles?: number;
  users?: number;
  messages: number;
  calls: number;
  connections: number;
  pendingRequests: number;
  posts?: number;
  reels?: number;
  stories?: number;
  notes?: number;
};
/** The last post that is loaded without a gap; older ones come after it (GET /api/feed). */
export type FeedPlace = { before: string; beforeId: string };
export type BootstrapData = {
  feedNext?: FeedPlace | null;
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
