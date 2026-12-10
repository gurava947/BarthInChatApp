import type { AccountExtras, ArchivedStory, BootstrapData, ChatTheme, FeedComment, FeedPost, MediaFile, NotificationItem, ProfileInfo, Message, MessageKind, MessagePayloadInput, PrivacySettings, StorageInfo, StorageUsage, StoryUpdate, User, UserNote } from "../types";
import { isSupabaseChatMode } from "./chatBackend";

const apiBase = "/api";
export const realtimeUrl = window.location.origin;
export { isSupabaseChatMode };

export async function authorizationHeaders(headers?: HeadersInit): Promise<Headers> {
  const result = new Headers(headers);
  const { supabase } = await import("./supabase");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Could not read the sign-in session: ${error.message}`);
  if (!data.session?.access_token) throw new Error("Your session has expired. Sign in again.");
  result.set("Authorization", `Bearer ${data.session.access_token}`);
  return result;
}

/** How this server delivers live updates and takes uploads: locally, or as Vercel functions. */
export interface ServerInfo {
  live: "socket" | "broadcast";
  uploads: "server" | "direct";
  maxUploadBytes: number;
}
export type UploadProgress = (fraction: number) => void;
let serverInfoRequest: Promise<ServerInfo> | null = null;
export function serverInfo(): Promise<ServerInfo> {
  serverInfoRequest ??= fetch(`${apiBase}/health`)
    .then((response): Promise<Partial<ServerInfo>> | Partial<ServerInfo> => response.ok ? response.json() : {})
    .then((info) => ({ live: info.live === "broadcast" ? "broadcast" : "socket", uploads: info.uploads === "direct" ? "direct" : "server", maxUploadBytes: typeof info.maxUploadBytes === "number" && info.maxUploadBytes > 0 ? info.maxUploadBytes : 25 * 1024 * 1024 } as const))
    .catch((error: unknown) => {
      serverInfoRequest = null;
      throw error instanceof Error ? error : new Error("Cannot reach the INChat server.");
    });
  return serverInfoRequest;
}

// Hosted (Vercel) requests are limited to about 4.5 MB, so bigger files go straight to storage.
const largeFileBytes = 4 * 1024 * 1024;
const fileExtensions: Record<string, string> = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
  "video/mp4": ".mp4", "video/webm": ".webm",
  "audio/webm": ".webm", "audio/mpeg": ".mp3", "audio/ogg": ".ogg", "audio/mp4": ".m4a", "audio/wav": ".wav",
  "application/pdf": ".pdf",
};

async function uploadToStorage(userId: string, file: File, onProgress?: UploadProgress): Promise<MediaFile> {
  const mimeType = file.type || "application/octet-stream";
  const extension = file.name.toLowerCase().endsWith(".jpeg") && mimeType === "image/jpeg" ? ".jpeg" : fileExtensions[mimeType];
  if (!extension) throw new Error("This media type is not supported.");
  const pathname = `media/${userId}/${crypto.randomUUID()}${extension}`;
  const { uploadPresigned } = await import("@vercel/blob/client");
  try {
    await uploadPresigned(pathname, file, {
      access: "private",
      contentType: mimeType,
      handleUploadUrl: `${apiBase}/media/upload-url`,
      // Big files go up in parallel parts that retry on their own.
      multipart: file.size > 12 * 1024 * 1024,
      onUploadProgress: onProgress ? ({ percentage }) => onProgress(Math.min(0.99, percentage / 100)) : undefined,
      headers: Object.fromEntries(await authorizationHeaders()),
    });
  } catch (error) {
    throw new Error(error instanceof Error && error.message ? `Upload failed: ${error.message}` : "Cannot upload media to the INChat server.");
  }
  const result = await request<{ media: MediaFile }>("/media/complete", {
    method: "POST",
    body: JSON.stringify({ pathname, name: file.name, mimeType }),
  });
  return absoluteMedia(result.media);
}

function absoluteMedia(media: MediaFile): MediaFile {
  return { ...media, url: new URL(media.url, realtimeUrl).toString() };
}

function normalizeMessage(message: Message): Message {
  if (message.payload?.kind === "media") {
    return { ...message, payload: { ...message.payload, files: message.payload.files.map(absoluteMedia) } };
  }
  if (message.payload?.kind === "feed" && message.payload.post?.media) {
    return {
      ...message,
      payload: { ...message.payload, post: { ...message.payload.post, media: absoluteMedia(message.payload.post.media) } },
    };
  }
  return message;
}

function normalizeBootstrap(data: BootstrapData): BootstrapData {
  return {
    ...data,
    chats: data.chats.map((chat) => ({
      ...chat,
      messages: chat.messages.map(normalizeMessage),
    })),
    feed: data.feed.map((post) => ({ ...post, media: post.media ? absoluteMedia(post.media) : null })),
    updates: data.updates.map((update) => ({ ...update, media: update.media ? absoluteMedia(update.media) : null })),
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (isSupabaseChatMode) {
    throw new Error("This feature is not available in Supabase chat mode yet.");
  }
  const headers = await authorizationHeaders(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers,
      // Small deletes may run while the tab closes (pending chat delete); let them finish.
      keepalive: init?.method === "DELETE",
    });
  } catch {
    throw new Error("Cannot reach the INChat server. Check that the app service is running.");
  }

  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Local API request failed (${response.status}).`);
  return result;
}

export const api = {
  logout: () => isSupabaseChatMode
    ? Promise.resolve({ signedOut: true })
    : request<{ signedOut: boolean }>("/logout", { method: "POST" }),
  login: async (name: string, email: string) => isSupabaseChatMode
    ? { user: await (await import("./supabaseChat")).loadSupabaseChatUser(name, email) }
    : request<{ user: User }>("/login", {
        method: "POST",
        body: JSON.stringify({ name, email }),
      }),
  deleteAccount: (userId: string, confirmationEmail: string) => request<{ deleted: boolean }>("/account", {
    method: "DELETE",
    body: JSON.stringify({ userId, confirmationEmail }),
  }),
  bootstrap: async (userId: string) => isSupabaseChatMode
    ? await (await import("./supabaseChat")).loadSupabaseChatBootstrap(userId)
    : normalizeBootstrap(await request<BootstrapData>(`/bootstrap?userId=${encodeURIComponent(userId)}`)),
  loadOlderMessages: async (contactId: string, beforeMessageId: number) => {
    if (isSupabaseChatMode) return (await import("./supabaseChat")).loadOlderSupabaseMessages(contactId, beforeMessageId);
    const result = await request<{ messages: Message[]; hasMore: boolean }>(
      `/chats/${encodeURIComponent(contactId)}/messages?before=${beforeMessageId}`,
    );
    return { ...result, messages: result.messages.map(normalizeMessage) };
  },
  uploadMedia: async (userId: string, file: File, onProgress?: UploadProgress) => {
    if (isSupabaseChatMode) throw new Error("Media uploads are not enabled in hosted chat yet.");
    const info = await serverInfo().catch(() => null);
    const limit = info?.maxUploadBytes ?? 25 * 1024 * 1024;
    // Say so before sending anything, instead of failing after a long upload.
    if (file.size > limit) throw new Error(`"${file.name}" is ${(file.size / 1048576).toFixed(1)} MB. Files can be up to ${Math.round(limit / 1048576)} MB.`);
    if (file.size === 0) throw new Error(`"${file.name}" is empty.`);
    if (file.size > largeFileBytes && info?.uploads === "direct") return uploadToStorage(userId, file, onProgress);
    const headers = await authorizationHeaders();
    headers.set("Content-Type", file.type || "application/octet-stream");
    headers.set("X-User-Id", userId);
    headers.set("X-File-Name", encodeURIComponent(file.name));
    // XMLHttpRequest, because fetch cannot report upload progress.
    const result = await new Promise<{ status: number; body: { media?: MediaFile; error?: string } }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${apiBase}/media`);
      headers.forEach((value, key) => xhr.setRequestHeader(key, value));
      if (onProgress) xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.min(0.99, event.loaded / event.total)); };
      xhr.onload = () => {
        let body: { media?: MediaFile; error?: string } = {};
        try { body = JSON.parse(xhr.responseText) as typeof body; } catch { /* not JSON */ }
        resolve({ status: xhr.status, body });
      };
      xhr.onerror = () => reject(new Error("Cannot upload media to the INChat server. Check your connection and try again."));
      xhr.ontimeout = xhr.onerror;
      xhr.send(file);
    });
    if (result.status === 413) throw new Error(`"${file.name}" is too big for this server.`);
    if (result.status < 200 || result.status >= 300) throw new Error(result.body.error ?? `Media upload failed (${result.status}).`);
    if (!result.body.media) throw new Error("The server did not return the uploaded media.");
    onProgress?.(1);
    return absoluteMedia(result.body.media);
  },
  sendMessage: async (senderId: string, recipientId: string, body: string, kind: MessageKind = "text", payload?: MessagePayloadInput) =>
    isSupabaseChatMode
      ? kind === "text"
        ? (await import("./supabaseChat")).sendSupabaseTextMessage(senderId, recipientId, body)
        : Promise.reject(new Error("Only text messages are enabled in hosted chat yet."))
      : request<{ id: number; createdAt: string }>("/messages", {
        method: "POST",
        body: JSON.stringify({ senderId, recipientId, body, kind, ...(payload ? { payload } : {}) }),
      }),
  sendReply: (senderId: string, recipientId: string, body: string, replyToId: number) => request<{ id: number }>("/messages", {
    method: "POST",
    body: JSON.stringify({ senderId, recipientId, body, kind: "text", replyToId }),
  }),
  editMessage: (userId: string, messageId: number, body: string) => request<{ edited: boolean }>(`/messages/${messageId}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, body }),
  }),
  reactToMessage: (userId: string, messageId: number, emoji: string | null) => request<{ emoji: string | null }>(`/messages/${messageId}/reaction`, {
    method: "PUT",
    body: JSON.stringify({ userId, emoji }),
  }),
  pinMessage: (userId: string, messageId: number, pinned: boolean) => request<{ pinned: boolean }>(`/messages/${messageId}/pin`, {
    method: "PUT",
    body: JSON.stringify({ userId, pinned }),
  }),
  forwardMessage: (userId: string, messageId: number, recipientId: string) => request<{ id: number }>(`/messages/${messageId}/forward`, {
    method: "POST",
    body: JSON.stringify({ userId, recipientId }),
  }),
  setChatFlags: (userId: string, contactId: string, flags: { muted?: boolean; muteSeconds?: number; pinned?: boolean; archived?: boolean }) => request<{ muted: boolean }>(`/chats/${encodeURIComponent(contactId)}/flags`, {
    method: "PUT",
    body: JSON.stringify({ userId, ...flags }),
  }),
  getSettings: (userId: string) => request<{ privacy: PrivacySettings; extras: AccountExtras; usage: StorageUsage }>(`/settings?userId=${encodeURIComponent(userId)}`),
  saveExtras: (userId: string, extras: Partial<AccountExtras>) => request<{ extras: AccountExtras }>("/settings", {
    method: "PUT",
    body: JSON.stringify({ userId, extras }),
  }),
  setDisappearing: (userId: string, contactId: string, seconds: number) => request<{ seconds: number }>(`/chats/${encodeURIComponent(contactId)}/disappearing`, {
    method: "PUT",
    body: JSON.stringify({ userId, seconds }),
  }),
  storyArchive: (userId: string) => request<{ stories: ArchivedStory[] }>(`/updates/archive?userId=${encodeURIComponent(userId)}`),
  deleteArchivedStory: (userId: string, id: string) => request<{ deleted: boolean }>(`/updates/archive/${encodeURIComponent(id)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  savePrivacy: (userId: string, privacy: Partial<PrivacySettings>) => request<{ privacy: PrivacySettings }>("/settings", {
    method: "PUT",
    body: JSON.stringify({ userId, privacy }),
  }),
  openSavedMessages: (userId: string) => request<{ id: string }>("/saved", { method: "POST", body: JSON.stringify({ userId }) }),
  createGroup: (userId: string, name: string, memberIds: string[]) => request<{ id: string }>("/groups", { method: "POST", body: JSON.stringify({ userId, name, memberIds }) }),
  setBlocked: (userId: string, contactId: string, blocked: boolean) => request<{ blocked: boolean }>(`/blocks/${encodeURIComponent(contactId)}`, { method: "PUT", body: JSON.stringify({ userId, blocked }) }),
  report: (userId: string, targetId: string, reason: string, details: string) => request<{ reported: boolean }>("/reports", { method: "POST", body: JSON.stringify({ userId, targetId, reason, details }) }),
  clearChatHistory: (userId: string, contactId: string) => request<{ hidden: number }>(`/chats/${encodeURIComponent(contactId)}/history`, { method: "DELETE", body: JSON.stringify({ userId }) }),
  hideMessages: (userId: string, messageIds: number[]) => request<{ hidden: number }>("/messages/hide", { method: "POST", body: JSON.stringify({ userId, messageIds }) }),
  accountOverview: (userId: string) => request<{ blocked: { id: string; name: string }[]; devices: { id: string; agent: string; lastActive: string; current: boolean }[] }>(`/account/overview?userId=${encodeURIComponent(userId)}`),
  forgetOtherDevices: (userId: string) => request<{ cleared: boolean }>("/devices/others", { method: "DELETE", body: JSON.stringify({ userId }) }),
  createFeedPost: (userId: string, kind: "post" | "reel", mediaId: string | null, caption: string) => request<{ post: FeedPost }>("/feed", {
    method: "POST",
    body: JSON.stringify({ userId, kind, mediaId, caption }),
  }),
  updateFeedPost: (postId: string, userId: string, caption: string) => request<{ updated: boolean; caption: string }>(`/feed/${encodeURIComponent(postId)}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, caption }),
  }),
  feedAction: (postId: string, userId: string, action: "like" | "repost" | "save", active: boolean) => request<{ liked?: boolean; saved?: boolean; reposted?: boolean }>(
    `/feed/${encodeURIComponent(postId)}/${action}${active ? "" : `?userId=${encodeURIComponent(userId)}`}`,
    active ? { method: "POST", body: JSON.stringify({ userId }) } : { method: "DELETE" },
  ),
  addFeedComment: async (postId: string, userId: string, text: string, parentId: string | null = null) => {
    const result = await request<{ comment: FeedComment }>(`/feed/${postId}/comments`, {
      method: "POST",
      body: JSON.stringify({ userId, text, parentId }),
    });
    if (!result.comment) throw new Error("The server did not return the saved comment.");
    return result.comment;
  },
  getFeedComments: (postId: string, userId: string) => request<{ comments: FeedComment[] }>(`/feed/${encodeURIComponent(postId)}/comments?userId=${encodeURIComponent(userId)}`),
  notifications: (userId: string) => request<{ items: NotificationItem[] }>(`/notifications?userId=${encodeURIComponent(userId)}`),
  profileInfo: (profileId: string, userId: string) => request<ProfileInfo>(`/profiles/${encodeURIComponent(profileId)}?userId=${encodeURIComponent(userId)}`),
  deleteMedia: (mediaId: string, userId: string) => request<{ deleted: boolean }>(`/media/${encodeURIComponent(mediaId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  deleteFeedPost: (postId: string, userId: string) => request<{ deleted: boolean }>(`/feed/${encodeURIComponent(postId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  createUpdate: (userId: string, mediaId: string | null, caption: string, audience: "all" | "close" = "all") => request<{ update: StoryUpdate }>("/updates", {
    method: "POST",
    body: JSON.stringify({ userId, mediaId, caption, audience }),
  }),
  viewUpdate: (updateId: string) => request<{ viewed: boolean }>(`/updates/${encodeURIComponent(updateId)}/view`, { method: "POST" }),
  deleteUpdate: (updateId: string, userId: string) => request<{ deleted: boolean }>(`/updates/${encodeURIComponent(updateId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  createNote: (userId: string, text: string) => request<{ note: UserNote }>("/notes", {
    method: "POST",
    body: JSON.stringify({ userId, text }),
  }),
  deleteNote: (noteId: string, userId: string) => request<{ deleted: boolean }>(`/notes/${encodeURIComponent(noteId)}?userId=${encodeURIComponent(userId)}`, { method: "DELETE" }),
  markChatRead: (userId: string, contactId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ markSupabaseChatRead }) => markSupabaseChatRead(userId, contactId))
    : request<{ contactId: string; lastReadMessageId: number; updatedAt: string }>(`/chats/${encodeURIComponent(contactId)}/read`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),
  markAllRead: (userId: string) => request<{ markedRead: boolean }>("/messages/read-all", {
    method: "POST",
    body: JSON.stringify({ userId }),
  }),
  setChatTheme: (userId: string, contactId: string, theme: ChatTheme) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ saveSupabaseChatTheme }) => saveSupabaseChatTheme(userId, contactId, theme))
    : request<{ contactId: string; theme: ChatTheme; updatedAt: string }>(`/chats/${encodeURIComponent(contactId)}/preferences`, {
      method: "PUT",
      body: JSON.stringify({ userId, theme }),
    }),
  deleteChat: (userId: string, contactId: string) => request<{ deleted: boolean; deletedMessages: number; deletedCalls: number }>(`/chats/${encodeURIComponent(contactId)}`, {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
  deleteCall: (callId: number, userId: string) => request<{ deleted: boolean }>(`/calls/${callId}?userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }),
  deleteMessage: (messageId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ deleteSupabaseMessage }) => deleteSupabaseMessage(messageId, userId))
    : request<{ deleted: boolean }>(`/messages/${messageId}?userId=${encodeURIComponent(userId)}`, {
      method: "DELETE",
    }),
  clearCallHistory: (userId: string) => request<{ deletedCalls: number }>("/calls", {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
  votePoll: (userId: string, pollId: number, optionId: number) => request<{ voted: boolean }>(`/polls/${pollId}/votes`, {
    method: "POST",
    body: JSON.stringify({ userId, optionId }),
  }),
  rsvpEvent: (userId: string, eventId: number, response: "going" | "interested" | "not_going") => request<{ saved: boolean }>(`/events/${eventId}/rsvp`, {
    method: "POST",
    body: JSON.stringify({ userId, response }),
  }),
  startLiveLocation: async (userId: string, recipientId: string, latitude: number, longitude: number, accuracy: number | null, durationMinutes: 5 | 10 | 15) => {
    const result = await request<{ share: { id: string; expiresAt: string } }>("/location-shares", {
    method: "POST",
      body: JSON.stringify({ userId, recipientId, consent: true, coords: { latitude, longitude, accuracy }, durationMinutes }),
    });
    return { shareId: result.share.id, expiresAt: result.share.expiresAt };
  },
  updateLiveLocation: (userId: string, shareId: string, latitude: number, longitude: number, accuracy: number | null) => request<{ updated: boolean }>(`/location-shares/${encodeURIComponent(shareId)}`, {
    method: "PATCH",
    body: JSON.stringify({ userId, latitude, longitude, accuracy }),
  }),
  stopLiveLocation: (userId: string, shareId: string) => request<{ stopped: boolean }>(`/location-shares/${encodeURIComponent(shareId)}`, {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
  sendConnectionRequest: (senderId: string, recipientId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ sendSupabaseConnectionRequest }) => sendSupabaseConnectionRequest(senderId, recipientId))
    : request<{ id: number; status: "pending" }>("/connection-requests", {
      method: "POST",
      body: JSON.stringify({ senderId, recipientId }),
    }),
  acceptConnectionRequest: (requestId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ acceptSupabaseConnectionRequest }) => acceptSupabaseConnectionRequest(requestId, userId))
    : request<{ connected: boolean }>(`/connection-requests/${requestId}/accept`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),
  declineConnectionRequest: (requestId: number, userId: string) => isSupabaseChatMode
    ? import("./supabaseChat").then(({ declineSupabaseConnectionRequest }) => declineSupabaseConnectionRequest(requestId, userId))
    : request<{ declined: boolean }>(`/connection-requests/${requestId}/decline`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    }),
  followUser: (followerId: string, followeeId: string) => request<{ status: "accepted" | "pending"; requestId?: number }>("/follows", {
    method: "POST",
    body: JSON.stringify({ followerId, followeeId }),
  }),
  unfollowUser: (followerId: string, followeeId: string) => request<{ unfollowed: boolean }>("/follows", {
    method: "DELETE",
    body: JSON.stringify({ followerId, followeeId }),
  }),
  clearStorage: (userId: string) => request<{ cleared: boolean; hiddenMessages: number; hiddenCalls: number; storage: StorageInfo }>("/storage", {
    method: "DELETE",
    body: JSON.stringify({ userId }),
  }),
};
