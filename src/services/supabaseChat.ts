import type { BootstrapData, Chat, ChatTheme, ConnectionRequest, DirectoryUser, Message, User } from "../types";
import { t } from "../i18n";
import { supabase } from "./supabase";

type ProfileRow = {
  id: string;
  name: string;
  created_at: string;
  last_seen_at: string | null;
};

type MessageRow = {
  id: number | string;
  sender_id: string;
  recipient_id: string;
  body: string;
  content_type: string;
  created_at: string;
};

const avatarPalette = [
  ["#e2f3e8", "#159b62"],
  ["#fcece8", "#d87963"],
  ["#edf0ff", "#6975c9"],
  ["#fff3d9", "#b58a2d"],
  ["#e8eef5", "#59738d"],
];
const bubbleThemeValues = new Set(["featured-1", "featured-2", "featured-3", "featured-4", "nature-1", "nature-2", "nature-3", "nature-4", "live-1", "live-2", "live-3", "live-4", "minimal-1", "minimal-2", "minimal-3", "minimal-4", "doodle-1", "doodle-2", "doodle-3", "doodle-4"]);
const wallpaperThemeValues = new Set(["none", "featured-1", "featured-2", "featured-3", "featured-4", "nature-1", "nature-2", "nature-3", "nature-4", "live-1", "live-2", "live-3", "live-4", "vibrant-1", "vibrant-2", "vibrant-3", "vibrant-4", "gradient-1", "gradient-2", "gradient-3", "gradient-4", "colour-1", "colour-2", "colour-3"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function colors(name: string) {
  const index = [...name].reduce((value, character) => value + character.charCodeAt(0), 0) % avatarPalette.length;
  const [bg, fg] = avatarPalette[index];
  return { bg, fg };
}

function displayTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(t("Supabase returned an invalid message timestamp."));
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function validChatTheme(value: unknown): ChatTheme | null {
  if (!value || typeof value !== "object" || !("bubble" in value) || !("wallpaper" in value)) return null;
  const { bubble, wallpaper } = value;
  if (typeof bubble !== "string" || !bubbleThemeValues.has(bubble) || typeof wallpaper !== "string" || !wallpaperThemeValues.has(wallpaper)) return null;
  return {
    bubble: bubble as ChatTheme["bubble"],
    wallpaper: wallpaper as ChatTheme["wallpaper"],
  };
}

function toMessage(row: MessageRow, userId: string): Message | null {
  if (row.content_type !== "text") return null;
  const id = Number(row.id);
  if (!Number.isSafeInteger(id)) throw new Error(t("A chat message ID is outside the supported range."));
  return {
    id,
    author: row.sender_id === userId ? "me" : "them",
    text: row.body,
    time: displayTime(row.created_at),
    createdAt: row.created_at,
    kind: "text",
    payload: { kind: "text" },
  };
}

async function authenticatedUser(expectedId?: string) {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(t("Could not verify the Supabase session: {error}", { error: error.message }));
  if (!data.user) throw new Error(t("Your session has expired. Sign in again."));
  if (!data.user.email_confirmed_at) throw new Error(t("Verify your email address before using chat."));
  requireUuid(data.user.id, t("The authenticated user ID"));
  if (expectedId && data.user.id !== expectedId) throw new Error(t("The signed-in account changed. Refresh and try again."));
  return data.user;
}

function throwQueryError(operation: string, error: { message: string } | null) {
  if (error) throw new Error(`${operation}: ${error.message}`);
}

function requireUuid(value: string, label: string) {
  if (!uuidPattern.test(value)) throw new Error(t("{label} is invalid.", { label }));
}

export async function loadSupabaseChatUser(name: string, email: string): Promise<User> {
  const authUser = await authenticatedUser();
  if (authUser.email?.toLowerCase() !== email.toLowerCase()) {
    throw new Error(t("The signed-in Supabase account does not match this email."));
  }
  const { data, error } = await supabase
    .from("profiles")
    .select("id,name,created_at")
    .eq("id", authUser.id)
    .maybeSingle();
  throwQueryError(t("Could not load your Supabase profile"), error);
  if (!data) throw new Error(t("The Supabase profile is missing. Apply the app migration, then sign in again."));
  const profileName = typeof data.name === "string" && data.name.trim() ? data.name.trim() : name;
  return { id: data.id, email: authUser.email, name: profileName, createdAt: data.created_at };
}

export async function loadSupabaseChatBootstrap(userId: string): Promise<BootstrapData> {
  const authUser = await authenticatedUser(userId);
  const [
    profileResult,
    profilesResult,
    connectionsResult,
    requestsResult,
    readsResult,
    peerReadsResult,
    preferencesResult,
    hiddenResult,
  ] = await Promise.all([
    supabase.from("profiles").select("id,name,created_at").eq("id", userId).maybeSingle(),
    supabase.from("profiles").select("id,name,created_at,last_seen_at").neq("id", userId).order("name").limit(500),
    supabase.from("connections").select("user_a_id,user_b_id").or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`),
    supabase.from("connection_requests").select("id,sender_id,recipient_id,status,created_at").or(`sender_id.eq.${userId},recipient_id.eq.${userId}`).order("created_at"),
    supabase.from("chat_reads").select("peer_id,last_read_message_id,updated_at").eq("user_id", userId),
    supabase.from("chat_reads").select("user_id,last_read_message_id").eq("peer_id", userId),
    supabase.from("chat_preferences").select("peer_id,theme_json").eq("user_id", userId),
    supabase.from("hidden_messages").select("message_id").eq("user_id", userId).limit(10000),
  ]);
  throwQueryError(t("Could not load your Supabase profile"), profileResult.error);
  throwQueryError(t("Could not load Supabase people"), profilesResult.error);
  throwQueryError(t("Could not load Supabase connections"), connectionsResult.error);
  throwQueryError(t("Could not load Supabase connection requests"), requestsResult.error);
  throwQueryError(t("Could not load Supabase read markers"), readsResult.error);
  throwQueryError(t("Could not load peer read markers"), peerReadsResult.error);
  throwQueryError(t("Could not load Supabase chat preferences"), preferencesResult.error);
  throwQueryError(t("Could not load hidden messages"), hiddenResult.error);
  if (!profileResult.data) throw new Error(t("The Supabase profile is missing. Apply the app migration, then sign in again."));

  const profiles = (profilesResult.data ?? []) as ProfileRow[];
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const connectedPeerIds = (connectionsResult.data ?? []).map((connection) =>
    connection.user_a_id === userId ? connection.user_b_id : connection.user_a_id,
  );
  const requests = requestsResult.data ?? [];
  const incomingRequests: ConnectionRequest[] = requests
    .filter((request) => request.recipient_id === userId && request.status === "pending")
    .flatMap((request) => {
      const sender = profileById.get(request.sender_id);
      if (!sender) return [];
      const id = Number(request.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error(t("Supabase returned an invalid connection request ID."));
      return [{
        id,
        senderId: sender.id,
        senderName: sender.name,
        createdAt: request.created_at,
      }];
    });
  const outgoingIds = new Set(requests.filter((request) => request.sender_id === userId && request.status === "pending").map((request) => request.recipient_id));
  const incomingIds = new Set(incomingRequests.map((request) => request.senderId));
  const connectedIds = new Set(connectedPeerIds);
  const directory: DirectoryUser[] = profiles.map((profile) => {
    const status = connectedIds.has(profile.id)
      ? "connected"
      : outgoingIds.has(profile.id)
        ? "outgoing"
        : incomingIds.has(profile.id)
          ? "incoming"
          : "available";
    return {
      id: profile.id,
      name: profile.name,
      initials: initials(profile.name),
      ...colors(profile.name),
      online: false,
      lastSeenAt: profile.last_seen_at,
      status,
    };
  });
  const readByPeer = new Map((readsResult.data ?? []).map((read) => [read.peer_id, Number(read.last_read_message_id)]));
  const peerReadByUser = new Map((peerReadsResult.data ?? []).map((read) => [read.user_id, Number(read.last_read_message_id)]));
  const hiddenMessageIds = new Set((hiddenResult.data ?? []).map((row) => String(row.message_id)));
  const preferences = new Map((preferencesResult.data ?? []).map((row) => [row.peer_id, row.theme_json]));

  const chatResults: Array<Chat | null> = await Promise.all(connectedPeerIds.map(async (peerId): Promise<Chat | null> => {
    const profile = profileById.get(peerId);
    if (!profile) return null;
    const { data: rows, error } = await supabase
      .from("messages")
      .select("id,sender_id,recipient_id,body,content_type,created_at")
      .or(`and(sender_id.eq.${userId},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${userId})`)
      .order("id", { ascending: false })
      .limit(101);
    throwQueryError(t("Could not load the conversation with {name}", { name: profile.name }), error);
    const lastReadMessageId = readByPeer.get(peerId) ?? 0;
    const { count: unreadCount, error: unreadError } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("sender_id", peerId)
      .eq("recipient_id", userId)
      .gt("id", lastReadMessageId);
    throwQueryError(t("Could not count unread messages from {name}", { name: profile.name }), unreadError);
    const visibleRows = ((rows ?? []) as MessageRow[]).filter((row) => !hiddenMessageIds.has(String(row.id)));
    const messages = visibleRows.slice(0, 100).reverse().flatMap((row) => {
      const message = toMessage(row, userId);
      return message ? [message] : [];
    });
    const lastMessage = messages[messages.length - 1];
    return {
      id: peerId,
      name: profile.name,
      initials: initials(profile.name),
      preview: lastMessage?.text ?? "Start a conversation",
      time: lastMessage?.time ?? "",
      unread: unreadCount ?? 0,
      lastReadMessageId,
      peerLastReadMessageId: peerReadByUser.get(peerId) ?? 0,
      hasMoreMessages: (rows ?? []).length > 100,
      ...colors(profile.name),
      online: false,
      lastSeenAt: profile.last_seen_at,
      messages,
    };
  }));
  const chats = chatResults.filter((chat): chat is NonNullable<typeof chat> => chat !== null);
  const chatPreferences = connectedPeerIds.flatMap((peerId) => {
    const theme = validChatTheme(preferences.get(peerId));
    return theme ? [{ contactId: peerId, theme }] : [];
  });

  chats.sort((first, second) => {
    const firstMessage = first.messages[first.messages.length - 1];
    const secondMessage = second.messages[second.messages.length - 1];
    return (secondMessage?.id ?? 0) - (firstMessage?.id ?? 0) || first.name.localeCompare(second.name);
  });

  const currentProfile = profileResult.data;
  return {
    user: {
      id: authUser.id,
      email: authUser.email ?? "",
      name: currentProfile.name,
      createdAt: currentProfile.created_at,
    },
    chats,
    calls: [],
    directory,
    incomingRequests,
    following: [],
    storage: { databaseBytes: 0, users: profiles.length + 1, messages: chats.reduce((total, chat) => total + chat.messages.length, 0), calls: 0, connections: chats.length, pendingRequests: incomingRequests.length },
    feed: [],
    updates: [],
    notes: [],
    chatPreferences,
    locationShares: [],
  };
}

export async function loadOlderSupabaseMessages(contactId: string, beforeMessageId: number) {
  const { id: userId } = await authenticatedUser();
  requireUuid(contactId, t("The conversation ID"));
  if (!Number.isSafeInteger(beforeMessageId) || beforeMessageId <= 0) throw new Error(t("The message cursor is invalid."));
  const { data, error } = await supabase
    .from("messages")
    .select("id,sender_id,recipient_id,body,content_type,created_at")
    .or(`and(sender_id.eq.${userId},recipient_id.eq.${contactId}),and(sender_id.eq.${contactId},recipient_id.eq.${userId})`)
    .lt("id", beforeMessageId)
    .order("id", { ascending: false })
    .limit(101);
  throwQueryError(t("Could not load older messages"), error);
  const { data: hidden, error: hiddenError } = await supabase.from("hidden_messages").select("message_id").eq("user_id", userId).limit(10000);
  throwQueryError(t("Could not load hidden-message markers"), hiddenError);
  const hiddenIds = new Set((hidden ?? []).map((row) => String(row.message_id)));
  const hasMore = (data ?? []).length > 100;
  const visibleRows = ((data ?? []) as MessageRow[]).filter((row) => !hiddenIds.has(String(row.id)));
  const messages = visibleRows.slice(0, 100).reverse().flatMap((row) => {
    const message = toMessage(row, userId);
    return message ? [message] : [];
  });
  return { messages, hasMore };
}

export async function sendSupabaseTextMessage(senderId: string, recipientId: string, body: string) {
  await authenticatedUser(senderId);
  requireUuid(recipientId, t("The recipient ID"));
  const text = body.trim();
  if (!recipientId || recipientId === senderId) throw new Error(t("Choose a valid connected person."));
  if (!text || text.length > 2000) throw new Error(t("Messages must contain 1–2,000 characters."));
  const { data, error } = await supabase
    .from("messages")
    .insert({ sender_id: senderId, recipient_id: recipientId, body: text, content_type: "text" })
    .select("id,created_at")
    .single();
  throwQueryError(t("Could not send this message"), error);
  if (!data) throw new Error(t("Supabase did not return the saved message."));
  const id = Number(data.id);
  if (!Number.isSafeInteger(id)) throw new Error(t("Supabase returned a message ID outside the supported range."));
  return { id, createdAt: data.created_at };
}

export async function markSupabaseChatRead(userId: string, peerId: string) {
  await authenticatedUser(userId);
  requireUuid(peerId, t("The conversation ID"));
  const { data, error } = await supabase
    .from("messages")
    .select("id")
    .eq("sender_id", peerId)
    .eq("recipient_id", userId)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  throwQueryError(t("Could not find the latest incoming message"), error);
  const lastReadMessageId = Number(data?.id ?? 0);
  if (!Number.isSafeInteger(lastReadMessageId) || lastReadMessageId < 0) throw new Error(t("Supabase returned an invalid read marker."));
  const { error: saveError } = await supabase.from("chat_reads").upsert({
    user_id: userId,
    peer_id: peerId,
    last_read_message_id: lastReadMessageId,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,peer_id" });
  throwQueryError(t("Could not update the read marker"), saveError);
  return { contactId: peerId, lastReadMessageId, updatedAt: new Date().toISOString() };
}

export async function sendSupabaseConnectionRequest(senderId: string, recipientId: string) {
  await authenticatedUser(senderId);
  requireUuid(recipientId, t("The recipient ID"));
  if (!recipientId || recipientId === senderId) throw new Error(t("Choose another account."));
  const { data, error } = await supabase
    .from("connection_requests")
    .insert({ sender_id: senderId, recipient_id: recipientId })
    .select("id,status")
    .single();
  throwQueryError(t("Could not send the connection request"), error);
  if (!data) throw new Error(t("Supabase did not return the saved connection request."));
  const id = Number(data.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(t("Supabase returned an invalid connection request ID."));
  return { id, status: "pending" as const };
}

export async function acceptSupabaseConnectionRequest(requestId: number, userId: string) {
  await authenticatedUser(userId);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) throw new Error(t("The connection request ID is invalid."));
  const { error } = await supabase.rpc("accept_connection_request", { p_request_id: requestId });
  throwQueryError(t("Could not accept the connection request"), error);
  return { connected: true };
}

export async function declineSupabaseConnectionRequest(requestId: number, userId: string) {
  await authenticatedUser(userId);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) throw new Error(t("The connection request ID is invalid."));
  const { error } = await supabase.rpc("decline_connection_request", { p_request_id: requestId });
  throwQueryError(t("Could not decline the connection request"), error);
  return { declined: true };
}

export async function deleteSupabaseMessage(messageId: number, userId: string) {
  await authenticatedUser(userId);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error(t("The message ID is invalid."));
  const { error, count } = await supabase.from("messages").delete({ count: "exact" }).eq("id", messageId).eq("sender_id", userId);
  throwQueryError(t("Could not delete the message"), error);
  if (count === 0) throw new Error(t("Message not found or you do not own it."));
  return { deleted: true };
}

export async function saveSupabaseChatTheme(userId: string, contactId: string, theme: ChatTheme) {
  await authenticatedUser(userId);
  requireUuid(contactId, t("The conversation ID"));
  const { error } = await supabase.from("chat_preferences").upsert({
    user_id: userId,
    peer_id: contactId,
    theme_json: theme,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,peer_id" });
  throwQueryError(t("Could not save the chat theme"), error);
  return { contactId, theme, updatedAt: new Date().toISOString() };
}
