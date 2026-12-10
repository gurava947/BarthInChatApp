// Messaging extras (replies, edits, reactions, pins, forwarding), per-chat flags and privacy settings.
import { randomUUID } from "node:crypto";
import { extname } from "node:path";

export const reactionEmojis = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉"];
const defaultPrivacy = { lastSeen: true, readReceipts: true, typing: true, privateAccount: false };
// Account-level lists that follow the account to every device.
const extraLists = ["closeFriends", "hideStoryFrom", "hiddenWords", "restricted", "favorites", "notInterested", "interested"];
const disappearChoices = [0, 86_400, 604_800, 7_776_000];

export function createFeatures({ database, mediaStore }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      privacy_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS message_meta (
      message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      reply_to_id INTEGER,
      forwarded_from TEXT,
      edited_at TEXT,
      pinned_at TEXT
    );
    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS chat_flags (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      muted INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, peer_id)
    );
  `);

  const privacyRow = database.prepare("SELECT privacy_json AS json FROM user_settings WHERE user_id = ?");
  const groupSenderRow = database.prepare("SELECT messages.sender_id AS id, users.name FROM messages JOIN chat_groups ON chat_groups.id = messages.recipient_id JOIN users ON users.id = messages.sender_id WHERE messages.id = ?");
  const metaRow = database.prepare("SELECT reply_to_id AS replyToId, forwarded_from AS forwardedFrom, edited_at AS editedAt, pinned_at AS pinnedAt FROM message_meta WHERE message_id = ?");
  const replyRow = database.prepare(`
    SELECT messages.id, messages.body, messages.content_type AS kind, users.name AS authorName
    FROM messages JOIN users ON users.id = messages.sender_id WHERE messages.id = ?
  `);
  const reactionRows = database.prepare("SELECT user_id AS userId, emoji FROM message_reactions WHERE message_id = ?");
  if (!database.prepare("PRAGMA table_info(chat_flags)").all().some((column) => column.name === "muted_until")) {
    database.exec("ALTER TABLE chat_flags ADD COLUMN muted_until TEXT");
  }
  if (!database.prepare("PRAGMA table_info(chat_flags)").all().some((column) => column.name === "disappear_seconds")) {
    database.exec("ALTER TABLE chat_flags ADD COLUMN disappear_seconds INTEGER NOT NULL DEFAULT 0");
    database.exec("ALTER TABLE chat_flags ADD COLUMN disappear_since TEXT");
  }
  if (!database.prepare("PRAGMA table_info(user_settings)").all().some((column) => column.name === "extras_json")) {
    database.exec("ALTER TABLE user_settings ADD COLUMN extras_json TEXT");
  }
  const flagsRow = database.prepare("SELECT muted, pinned, archived, muted_until AS mutedUntil, disappear_seconds AS disappearSeconds FROM chat_flags WHERE user_id = ? AND peer_id = ?");
  const extrasRow = database.prepare("SELECT extras_json AS json FROM user_settings WHERE user_id = ?");

  // A page full of chats needs the details of hundreds of messages. They are read together in a few
  // queries here, and the functions below look in this box first.
  let box = null;
  const collect = (sql, ids) => {
    const rows = [];
    for (let at = 0; at < ids.length; at += 400) {
      const part = ids.slice(at, at + 400);
      rows.push(...database.prepare(sql.replace("(?)", `(${part.map(() => "?").join(", ")})`)).all(...part));
    }
    return rows;
  };
  const openBox = (viewerId, messageIds) => {
    const meta = collect("SELECT message_id AS messageId, reply_to_id AS replyToId, forwarded_from AS forwardedFrom, edited_at AS editedAt, pinned_at AS pinnedAt FROM message_meta WHERE message_id IN (?)", messageIds);
    const reactions = new Map();
    for (const row of collect("SELECT message_id AS messageId, user_id AS userId, emoji FROM message_reactions WHERE message_id IN (?)", messageIds)) {
      reactions.set(row.messageId, [...(reactions.get(row.messageId) ?? []), row]);
    }
    const keyed = (rows, key) => new Map(rows.map((row) => [row[key], row]));
    box = {
      meta: keyed(meta, "messageId"),
      reactions,
      replies: keyed(collect("SELECT messages.id, messages.body, messages.content_type AS kind, users.name AS authorName FROM messages JOIN users ON users.id = messages.sender_id WHERE messages.id IN (?)", [...new Set(meta.map((row) => row.replyToId).filter(Boolean))]), "id"),
      senders: keyed(collect("SELECT messages.id AS messageId, messages.sender_id AS id, users.name FROM messages JOIN chat_groups ON chat_groups.id = messages.recipient_id JOIN users ON users.id = messages.sender_id WHERE messages.id IN (?)", messageIds), "messageId"),
      settings: keyed(database.prepare("SELECT user_id AS userId, privacy_json AS privacy, extras_json AS extras FROM user_settings").all(), "userId"),
      flags: keyed(database.prepare("SELECT peer_id AS peerId, muted, pinned, archived, muted_until AS mutedUntil, disappear_seconds AS disappearSeconds FROM chat_flags WHERE user_id = ?").all(viewerId), "peerId"),
    };
  };
  const closeBox = () => { box = null; };

  const extrasOf = (userId) => {
    let stored = {};
    try { stored = JSON.parse((box ? box.settings.get(userId)?.extras : extrasRow.get(userId)?.json) ?? "{}") ?? {}; } catch { /* keep the defaults */ }
    const extras = Object.fromEntries(extraLists.map((key) => [key, Array.isArray(stored[key]) ? stored[key].filter((value) => typeof value === "string") : []]));
    extras.collections = Array.isArray(stored.collections) ? stored.collections.filter((item) => typeof item?.id === "string" && typeof item?.name === "string" && Array.isArray(item?.postIds)) : [];
    return extras;
  };
  /** Story visibility: hidden from people on the author's "hide story from" list; close-friends stories only for that list. */
  const canSeeStory = (authorId, viewerId, audience) => {
    if (authorId === viewerId) return true;
    const extras = extrasOf(authorId);
    if (extras.hideStoryFrom.includes(viewerId)) return false;
    return audience !== "close" || extras.closeFriends.includes(viewerId);
  };
  // Disappearing messages: each side of a chat stores the same timer; messages sent after it was set expire.
  const expireDisappearing = () => {
    const timers = database.prepare("SELECT user_id AS a, peer_id AS b, disappear_seconds AS seconds, disappear_since AS since FROM chat_flags WHERE disappear_seconds > 0 AND user_id < peer_id").all();
    for (const timer of timers) {
      const cutoff = new Date(Date.now() - timer.seconds * 1000).toISOString();
      database.prepare(`
        DELETE FROM messages WHERE ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
          AND created_at >= ? AND created_at < ?
      `).run(timer.a, timer.b, timer.b, timer.a, timer.since ?? cutoff, cutoff);
    }
  };

  const privacyOf = (userId) => {
    try {
      return { ...defaultPrivacy, ...JSON.parse((box ? box.settings.get(userId)?.privacy : privacyRow.get(userId)?.json) ?? "{}") };
    } catch {
      return { ...defaultPrivacy };
    }
  };

  /** Ids of accounts whose posts are only for their connections and followers. */
  const privateAccounts = () => new Set(database.prepare("SELECT user_id AS id, privacy_json AS json FROM user_settings WHERE privacy_json LIKE '%privateAccount%'").all()
    .filter((row) => { try { return JSON.parse(row.json).privateAccount === true; } catch { return false; } }).map((row) => row.id));

  // Like Telegram, hiding your own last seen or read receipts also hides other people's from you.
  const bothAllow = (firstId, secondId, key) => privacyOf(firstId)[key] && privacyOf(secondId)[key];

  const decorate = (message, viewerId) => {
    const meta = box ? box.meta.get(message.id) : metaRow.get(message.id);
    const reactions = new Map();
    for (const row of box ? box.reactions.get(message.id) ?? [] : reactionRows.all(message.id)) {
      const entry = reactions.get(row.emoji) ?? { emoji: row.emoji, count: 0, mine: false };
      entry.count += 1;
      entry.mine ||= row.userId === viewerId;
      reactions.set(row.emoji, entry);
    }
    const reply = meta?.replyToId ? box ? box.replies.get(meta.replyToId) : replyRow.get(meta.replyToId) : null;
    const sender = box ? box.senders.get(message.id) : groupSenderRow.get(message.id);
    return {
      ...message,
      senderName: sender?.name ?? null,
      senderId: sender?.id ?? null,
      reactions: [...reactions.values()],
      editedAt: meta?.editedAt ?? null,
      pinned: Boolean(meta?.pinnedAt),
      forwardedFrom: meta?.forwardedFrom ?? null,
      replyTo: meta?.replyToId
        ? { id: meta.replyToId, authorName: reply?.authorName ?? "", text: reply ? reply.body || (reply.kind === "media" ? "Attachment" : reply.kind) : "Deleted message" }
        : null,
    };
  };

  const decorateChat = (chat, viewerId) => {
    const flags = box ? box.flags.get(chat.id) : flagsRow.get(viewerId, chat.id);
    const showSeen = bothAllow(viewerId, chat.id, "lastSeen");
    const showReads = bothAllow(viewerId, chat.id, "readReceipts");
    return {
      ...chat,
      messages: chat.messages.map((message) => decorate(message, viewerId)),
      muted: Boolean(flags?.muted) && (!flags.mutedUntil || flags.mutedUntil > new Date().toISOString()),
      pinned: Boolean(flags?.pinned),
      archived: Boolean(flags?.archived),
      disappearSeconds: Number(flags?.disappearSeconds ?? 0),
      ...(showSeen ? {} : { online: false, lastSeenAt: null, presenceHidden: true }),
      ...(showReads ? {} : { peerLastReadMessageId: 0, peerLastReadAt: null }),
    };
  };

  const decoratePerson = (person, viewerId) => bothAllow(viewerId, person.id, "lastSeen")
    ? person
    : { ...person, online: false, lastSeenAt: null };

  const setReply = (messageId, replyToId, senderId, recipientId) => {
    if (!Number.isSafeInteger(replyToId)) return;
    const target = database.prepare(`
      SELECT 1 FROM messages WHERE id = ?
        AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
          OR (recipient_id = ? AND recipient_id IN (SELECT id FROM chat_groups)))
    `).get(replyToId, senderId, recipientId, recipientId, senderId, recipientId);
    if (target) database.prepare("INSERT INTO message_meta (message_id, reply_to_id) VALUES (?, ?)").run(messageId, replyToId);
  };

  const register = ({ app, authEnabled, isConnected, emitUserChange }) => {
    const actor = (request) => request.authenticatedLocalUserId
      ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");

    // A message the actor takes part in, with a connection that still exists.
    const findMessage = (request, response) => {
      const userId = actor(request);
      const id = Number(request.params.messageId);
      const message = Number.isSafeInteger(id) && database.prepare(`
        SELECT id, sender_id AS senderId, recipient_id AS recipientId, body, content_type AS kind, metadata_json AS payloadJson
        FROM messages WHERE id = ? AND (sender_id = ? OR recipient_id = ?
          OR recipient_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
      `).get(id, userId, userId, userId);
      const inGroup = message && database.prepare("SELECT 1 FROM chat_groups WHERE id = ?").get(message.recipientId);
      if (!message || !(inGroup ? isConnected(userId, message.recipientId) : isConnected(message.senderId, message.recipientId))) {
        response.status(404).json({ error: "Message not found for this account." });
        return null;
      }
      return { ...message, userId };
    };
    const changed = (message) => emitUserChange([message.senderId, message.recipientId], "message-updated", { messageId: message.id });
    const setMeta = (messageId, column, value) => database.prepare(`
      INSERT INTO message_meta (message_id, ${column}) VALUES (?, ?)
      ON CONFLICT(message_id) DO UPDATE SET ${column} = excluded.${column}
    `).run(messageId, value);

    app.patch("/api/messages/:messageId", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const body = typeof request.body.body === "string" ? request.body.body.trim() : "";
      if (message.senderId !== message.userId || message.kind !== "text") return response.status(403).json({ error: "Only your own text messages can be edited." });
      if (!body || body.length > 2000) return response.status(400).json({ error: "Text messages must contain 1–2,000 characters." });
      database.prepare("UPDATE messages SET body = ? WHERE id = ?").run(body, message.id);
      setMeta(message.id, "edited_at", new Date().toISOString());
      changed(message);
      response.json({ edited: true });
    });

    app.put("/api/messages/:messageId/reaction", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const emoji = request.body.emoji;
      if (emoji !== null && !reactionEmojis.includes(emoji)) return response.status(400).json({ error: "Unsupported reaction." });
      if (emoji === null) database.prepare("DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?").run(message.id, message.userId);
      else database.prepare(`
        INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)
        ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji
      `).run(message.id, message.userId, emoji);
      changed(message);
      response.json({ emoji });
    });

    app.put("/api/messages/:messageId/pin", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const pinned = request.body.pinned === true;
      setMeta(message.id, "pinned_at", pinned ? new Date().toISOString() : null);
      changed(message);
      response.json({ pinned });
    });

    app.post("/api/messages/:messageId/forward", async (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const recipientId = typeof request.body.recipientId === "string" ? request.body.recipientId : "";
      if (recipientId === message.userId || !isConnected(message.userId, recipientId)) {
        return response.status(403).json({ error: "Forward to an accepted connection." });
      }
      let payload = {};
      try { payload = JSON.parse(message.payloadJson ?? "{}") ?? {}; } catch { /* keep the empty payload */ }
      const forwardable = ["text", "media", "feed", "contact"].includes(message.kind) || (message.kind === "location" && !payload.shareId);
      if (!forwardable) return response.status(400).json({ error: "This kind of message cannot be forwarded." });
      const createdAt = new Date().toISOString();
      if (message.kind === "media") {
        // Each upload is private to one conversation, so a forward gets its own copy of the file.
        const mediaIds = [];
        for (const mediaId of payload.mediaIds ?? []) {
          const media = database.prepare("SELECT * FROM media_files WHERE id = ?").get(mediaId);
          if (!media) continue;
          const id = randomUUID();
          const storageName = `${id}${extname(media.storage_name)}`;
          try {
            await mediaStore.copy(media.storage_name, storageName, media.mime_type);
          } catch (error) {
            console.error("Could not copy a forwarded file:", error);
            continue;
          }
          database.prepare("INSERT INTO media_files (id, owner_id, recipient_id, original_name, mime_type, byte_size, storage_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(id, message.userId, recipientId, media.original_name, media.mime_type, media.byte_size, storageName, createdAt);
          mediaIds.push(id);
        }
        payload = { mediaIds };
      }
      const id = Number(database.prepare("INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json) VALUES (?, ?, ?, ?, ?, ?)")
        .run(message.userId, recipientId, message.body, createdAt, message.kind, Object.keys(payload).length ? JSON.stringify(payload) : null).lastInsertRowid);
      const author = database.prepare("SELECT name FROM users WHERE id = ?").get(message.senderId)?.name ?? "";
      setMeta(id, "forwarded_from", metaRow.get(message.id)?.forwardedFrom ?? author);
      emitUserChange([message.userId, recipientId], "message", { messageId: id, senderId: message.userId, recipientId, body: message.body, kind: message.kind, createdAt });
      request.app.locals.pushMessage?.({ id, senderId: message.userId, recipientId, kind: message.kind, body: message.body, payload });
      response.status(201).json({ id });
    });

    app.put("/api/chats/:contactId/flags", (request, response) => {
      const userId = actor(request);
      const peerId = request.params.contactId;
      if (!userId || !isConnected(userId, peerId)) return response.status(403).json({ error: "Chat settings require an accepted connection." });
      const current = flagsRow.get(userId, peerId) ?? { muted: 0, pinned: 0, archived: 0 };
      const next = Object.fromEntries(["muted", "pinned", "archived"].map((key) => [
        key, typeof request.body[key] === "boolean" ? Number(request.body[key]) : current[key],
      ]));
      const seconds = Number(request.body.muteSeconds);
      const mutedUntil = typeof request.body.muted !== "boolean" ? current.mutedUntil ?? null
        : request.body.muted && seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null;
      database.prepare(`
        INSERT INTO chat_flags (user_id, peer_id, muted, pinned, archived, muted_until) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, peer_id) DO UPDATE SET muted = excluded.muted, pinned = excluded.pinned, archived = excluded.archived, muted_until = excluded.muted_until
      `).run(userId, peerId, next.muted, next.pinned, next.archived, mutedUntil);
      emitUserChange([userId], "chat-flags");
      response.json({ muted: Boolean(next.muted), pinned: Boolean(next.pinned), archived: Boolean(next.archived) });
    });

    app.put("/api/chats/:contactId/disappearing", (request, response) => {
      const userId = actor(request);
      const peerId = request.params.contactId;
      const seconds = Number(request.body.seconds);
      if (!userId || !isConnected(userId, peerId)) return response.status(403).json({ error: "Disappearing messages need an accepted connection." });
      if (!disappearChoices.includes(seconds)) return response.status(400).json({ error: "Choose Off, 24 hours, 7 days or 90 days." });
      const since = seconds ? new Date().toISOString() : null;
      for (const [owner, peer] of [[userId, peerId], [peerId, userId]]) {
        database.prepare(`
          INSERT INTO chat_flags (user_id, peer_id, disappear_seconds, disappear_since) VALUES (?, ?, ?, ?)
          ON CONFLICT(user_id, peer_id) DO UPDATE SET disappear_seconds = excluded.disappear_seconds, disappear_since = excluded.disappear_since
        `).run(owner, peer, seconds, since);
      }
      emitUserChange([userId, peerId], "chat-flags");
      response.json({ seconds });
    });

    app.get("/api/settings", (request, response) => {
      const userId = actor(request);
      if (!userId) return response.status(400).json({ error: "A valid userId is required." });
      const usage = { photos: 0, videos: 0, voice: 0, files: 0 };
      for (const media of database.prepare("SELECT mime_type AS type, byte_size AS bytes FROM media_files WHERE owner_id = ? OR recipient_id = ?").all(userId, userId)) {
        const key = media.type.startsWith("image/") ? "photos" : media.type.startsWith("video/") ? "videos" : media.type.startsWith("audio/") ? "voice" : "files";
        usage[key] += media.bytes;
      }
      response.json({ privacy: privacyOf(userId), extras: extrasOf(userId), usage });
    });

    app.put("/api/settings", (request, response) => {
      const userId = actor(request);
      if (!database.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) return response.status(400).json({ error: "A valid userId is required." });
      const privacy = privacyOf(userId);
      for (const key of Object.keys(defaultPrivacy)) {
        if (typeof request.body.privacy?.[key] === "boolean") privacy[key] = request.body.privacy[key];
      }
      const extras = extrasOf(userId);
      const incoming = request.body.extras ?? {};
      for (const key of extraLists) {
        if (!Array.isArray(incoming[key])) continue;
        const values = [...new Set(incoming[key].filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim().slice(0, key === "hiddenWords" ? 40 : 80)))];
        if (values.length > 500) return response.status(400).json({ error: "This list is too long." });
        extras[key] = values;
      }
      if (Array.isArray(incoming.collections)) {
        if (incoming.collections.length > 50) return response.status(400).json({ error: "You can have up to 50 collections." });
        extras.collections = incoming.collections
          .filter((item) => typeof item?.name === "string" && item.name.trim() && Array.isArray(item.postIds))
          .map((item) => ({ id: typeof item.id === "string" ? item.id.slice(0, 60) : randomUUID(), name: item.name.trim().slice(0, 40), postIds: [...new Set(item.postIds.filter((id) => typeof id === "string"))].slice(0, 500) }));
      }
      database.prepare(`
        INSERT INTO user_settings (user_id, privacy_json, extras_json) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET privacy_json = excluded.privacy_json, extras_json = excluded.extras_json
      `).run(userId, JSON.stringify(privacy), JSON.stringify(extras));
      const peers = database.prepare("SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS id FROM connections WHERE user_a_id = ? OR user_b_id = ?")
        .all(userId, userId, userId).map((row) => row.id);
      emitUserChange([userId, ...peers], "privacy");
      response.json({ privacy, extras });
    });
  };

  const isMuted = (userId, chatId) => {
    const flags = flagsRow.get(userId, chatId);
    return Boolean(flags?.muted) && (!flags.mutedUntil || flags.mutedUntil > new Date().toISOString());
  };

  return { register, openBox, closeBox, isMuted, decorate, decorateChat, decoratePerson, privacyOf, privateAccounts, setReply, extrasOf, canSeeStory, expireDisappearing };
}
