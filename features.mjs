// Messaging extras (replies, edits, reactions, pins, forwarding), per-chat flags and privacy settings.
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { createReader } from "./server/reads.mjs";

export const reactionEmojis = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉"];
const defaultPrivacy = { lastSeen: true, readReceipts: true, typing: true, privateAccount: false };
/** Who may see something of a person, or do something to them. The first choice of each is where it starts.
    "common" means people who know someone they know. */
export const privacyRules = {
  lastSeen: ["everyone", "contacts", "nobody"],
  photo: ["everyone", "contacts", "nobody"],
  bio: ["everyone", "contacts", "nobody"],
  birthday: ["contacts", "everyone", "nobody"],
  phone: ["nobody", "contacts", "everyone"],
  forwards: ["everyone", "contacts", "nobody"],
  calls: ["contacts", "nobody"],
  groups: ["contacts", "nobody"],
  messages: ["everyone", "common", "nobody"],
  email: ["everyone", "nobody"],
  findByPhone: ["everyone", "nobody"],
};
/** Someone who was blocked sees none of these, whatever the rule says. */
const hiddenFromBlocked = new Set(["lastSeen", "photo", "bio", "birthday", "phone", "messages", "calls", "email", "findByPhone"]);
const idList = (value) => [...new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string" && id.length < 80) : [])].slice(0, 500);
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
  const replyRow = database.prepare(`
    SELECT messages.id, messages.body, messages.content_type AS kind, users.name AS authorName, users.id AS authorId
    FROM messages JOIN users ON users.id = messages.sender_id WHERE messages.id = ?
  `);
  const reactionRows = database.prepare("SELECT user_id AS userId, emoji FROM message_reactions WHERE message_id = ?");
  if (!database.prepare("PRAGMA table_info(message_meta)").all().some((column) => column.name === "forwarded_id")) {
    database.exec("ALTER TABLE message_meta ADD COLUMN forwarded_id TEXT");
  }
  if (!database.prepare("PRAGMA table_info(message_meta)").all().some((column) => column.name === "adult_at")) {
    database.exec("ALTER TABLE message_meta ADD COLUMN adult_at TEXT");
  }
  // A reply that the away message of chat automation sent for someone is marked with the time it was sent.
  if (!database.prepare("PRAGMA table_info(message_meta)").all().some((column) => column.name === "auto_at")) {
    database.exec("ALTER TABLE message_meta ADD COLUMN auto_at TEXT");
  }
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
  const metaRow = database.prepare("SELECT reply_to_id AS replyToId, forwarded_from AS forwardedFrom, forwarded_id AS forwardedId, edited_at AS editedAt, pinned_at AS pinnedAt, adult_at AS adultAt, auto_at AS autoAt FROM message_meta WHERE message_id = ?");
  const flagsRow = database.prepare("SELECT muted, pinned, archived, muted_until AS mutedUntil, disappear_seconds AS disappearSeconds, disappear_since AS disappearSince FROM chat_flags WHERE user_id = ? AND peer_id = ?");
  const extrasRow = database.prepare("SELECT extras_json AS json FROM user_settings WHERE user_id = ?");

  const contactRows = database.prepare("SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS id FROM connections WHERE user_a_id = ? OR user_b_id = ?");
  const contactRow = database.prepare("SELECT 1 FROM connections WHERE user_a_id = ? AND user_b_id = ?");
  const blockRow = database.prepare("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?");
  const eitherBlockRow = database.prepare("SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)");
  const contactsOf = (userId) => contactRows.all(userId, userId, userId).map((row) => row.id);

  // A page full of chats needs the details of hundreds of messages. They are read together in a few
  // queries here, and the functions below look in this box first.
  let box = null;
  const { readMany, readRound, chunked } = createReader(database);
  const metaSql = "SELECT message_id AS messageId, reply_to_id AS replyToId, forwarded_from AS forwardedFrom, forwarded_id AS forwardedId, edited_at AS editedAt, pinned_at AS pinnedAt, adult_at AS adultAt, auto_at AS autoAt FROM message_meta WHERE message_id IN (?)";
  const reactionSql = "SELECT message_id AS messageId, user_id AS userId, emoji FROM message_reactions WHERE message_id IN (?)";
  const replySql = "SELECT messages.id, messages.body, messages.content_type AS kind, users.name AS authorName, users.id AS authorId FROM messages JOIN users ON users.id = messages.sender_id WHERE messages.id IN (?)";
  // Sealed notes on messages of encrypted chats (server/e2ee.mjs).
  const noteSql = "SELECT message_id AS messageId, user_id AS userId, sealed_json AS sealed FROM e2ee_notes WHERE message_id IN (?)";
  const senderSql = "SELECT messages.id AS messageId, messages.sender_id AS id, users.name FROM messages JOIN chat_groups ON chat_groups.id = messages.recipient_id JOIN users ON users.id = messages.sender_id WHERE messages.id IN (?)";
  /** What the box needs that depends on no message, as a plan for readRound (server/reads.mjs), so a page can ask for it together with the rest. */
  const boxQueries = (viewerId) => ({
    boxContacts: [["SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS id FROM connections WHERE user_a_id = ? OR user_b_id = ?", [viewerId, viewerId, viewerId]]],
    boxBlockedBy: [["SELECT user_id AS id FROM blocks WHERE blocked_id = ?", [viewerId]]],
    boxBlocking: [["SELECT blocked_id AS id FROM blocks WHERE user_id = ?", [viewerId]]],
    boxSettings: [["SELECT user_id AS userId, privacy_json AS privacy, extras_json AS extras FROM user_settings", []]],
    boxFlags: [["SELECT peer_id AS peerId, muted, pinned, archived, muted_until AS mutedUntil, disappear_seconds AS disappearSeconds, disappear_since AS disappearSince FROM chat_flags WHERE user_id = ?", [viewerId]]],
  });
  /** What the box needs to know about these messages. The replies they quote come next (replyQueries): they need the answer to this. */
  const messageQueries = (messageIds) => ({
    boxMeta: chunked(metaSql, messageIds),
    boxReactions: chunked(reactionSql, messageIds),
    boxSenders: chunked(senderSql, messageIds),
    boxNotes: chunked(noteSql, messageIds),
  });
  const replyQueries = (metaRows) => ({ boxReplies: chunked(replySql, [...new Set(metaRows.map((row) => row.replyToId).filter(Boolean))]) });
  /** rows: the answers to boxQueries, messageQueries and replyQueries. */
  const openBox = (viewerId, rows) => {
    const reactions = new Map();
    for (const row of rows.boxReactions) reactions.set(row.messageId, [...(reactions.get(row.messageId) ?? []), row]);
    const keyed = (list, key) => new Map(list.map((row) => [row[key], row]));
    box = {
      viewerId,
      privacy: new Map(),
      contacts: new Set(rows.boxContacts.map((row) => row.id)),
      blockedBy: new Set(rows.boxBlockedBy.map((row) => row.id)),
      blocking: new Set(rows.boxBlocking.map((row) => row.id)),
      meta: keyed(rows.boxMeta, "messageId"),
      reactions,
      replies: keyed(rows.boxReplies ?? [], "id"),
      senders: keyed(rows.boxSenders, "messageId"),
      notes: (rows.boxNotes ?? []).reduce((map, row) => map.set(row.messageId, [...(map.get(row.messageId) ?? []), { by: row.userId, sealed: JSON.parse(row.sealed) }]), new Map()),
      settings: keyed(rows.boxSettings, "userId"),
      flags: keyed(rows.boxFlags, "peerId"),
    };
  };
  /** A box for these messages, read in two rounds however many messages there are. */
  const openBoxFor = (viewerId, messageIds) => {
    const rows = readRound({ ...boxQueries(viewerId), ...messageQueries(messageIds) });
    Object.assign(rows, readRound(replyQueries(rows.boxMeta)));
    openBox(viewerId, rows);
  };
  const closeBox = () => { box = null; };

  const extrasFrom = (json) => {
    let stored = {};
    try { stored = JSON.parse(json ?? "{}") ?? {}; } catch { /* keep the defaults */ }
    const extras = Object.fromEntries(extraLists.map((key) => [key, Array.isArray(stored[key]) ? stored[key].filter((value) => typeof value === "string") : []]));
    extras.collections = Array.isArray(stored.collections) ? stored.collections.filter((item) => typeof item?.id === "string" && typeof item?.name === "string" && Array.isArray(item?.postIds)) : [];
    return extras;
  };
  const extrasOf = (userId) => extrasFrom(box ? box.settings.get(userId)?.extras : extrasRow.get(userId)?.json);
  /** Story visibility: hidden from people on the author's "hide story from" list; close-friends stories only for that list. */
  const canSeeStory = (authorId, viewerId, audience) => {
    if (authorId === viewerId) return true;
    const extras = extrasOf(authorId);
    if (extras.hideStoryFrom.includes(viewerId)) return false;
    return audience !== "close" || extras.closeFriends.includes(viewerId);
  };
  // Disappearing messages: each side of a chat stores the same timer; messages sent after it was set expire.
  /** One statement that deletes every message whose chat timer has run out, as [sql, values] for readMany (server/reads.mjs). */
  const expireStatement = () => {
    const [day, week, quarter] = disappearChoices.slice(1);
    const cutoff = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
    return [`
      DELETE FROM messages WHERE EXISTS (
        SELECT 1 FROM chat_flags AS timer
        WHERE timer.disappear_seconds > 0 AND timer.user_id < timer.peer_id AND timer.disappear_since IS NOT NULL
          AND ((messages.sender_id = timer.user_id AND messages.recipient_id = timer.peer_id) OR (messages.sender_id = timer.peer_id AND messages.recipient_id = timer.user_id))
          AND messages.created_at >= timer.disappear_since
          AND messages.created_at < CASE timer.disappear_seconds WHEN ${day} THEN ? WHEN ${week} THEN ? WHEN ${quarter} THEN ? END
      )
      RETURNING id, sender_id AS senderId, recipient_id AS recipientId, metadata_json AS payloadJson
    `, [cutoff(day), cutoff(week), cutoff(quarter)]];
  };
  const expireDisappearing = () => {
    const [sql, values] = expireStatement();
    database.prepare(sql).run(...values);
  };

  /** A chat that was just made starts with the timer its starter chose in Settings › Privacy › Auto-delete messages. Returns the seconds, or 0 when there is none. */
  const startTimer = (starterId, peerId, starterPrefs) => {
    const seconds = Number(starterPrefs?.autoDeleteDefault);
    if (!seconds || !disappearChoices.includes(seconds)) return 0;
    const since = new Date().toISOString();
    for (const [owner, peer] of [[starterId, peerId], [peerId, starterId]]) {
      database.prepare(`
        INSERT INTO chat_flags (user_id, peer_id, disappear_seconds, disappear_since) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, peer_id) DO UPDATE SET disappear_seconds = excluded.disappear_seconds, disappear_since = excluded.disappear_since
      `).run(owner, peer, seconds, since);
    }
    return seconds;
  };

  const privacyFrom = (json) => {
    let stored = {};
    try { stored = JSON.parse(json ?? "{}") ?? {}; } catch { /* keep the defaults */ }
    const privacy = { ...defaultPrivacy, ...stored, who: {} };
    for (const [rule, choices] of Object.entries(privacyRules)) {
      const saved = stored.who?.[rule];
      privacy.who[rule] = { to: choices.includes(saved?.to) ? saved.to : choices[0], always: idList(saved?.always), never: idList(saved?.never) };
    }
    // Before there were rules, last seen was only on or off.
    if (!stored.who?.lastSeen && stored.lastSeen === false) privacy.who.lastSeen.to = "nobody";
    privacy.lastSeen = privacy.who.lastSeen.to !== "nobody";
    return privacy;
  };
  const privacyOf = (userId) => {
    const known = box?.privacy.get(userId);
    if (known) return known;
    const privacy = privacyFrom(box ? box.settings.get(userId)?.privacy : privacyRow.get(userId)?.json);
    box?.privacy.set(userId, privacy);
    return privacy;
  };
  const isContact = (first, second) => {
    if (box?.viewerId === first) return box.contacts.has(second);
    if (box?.viewerId === second) return box.contacts.has(first);
    return Boolean(contactRow.get(...[first, second].sort()));
  };
  /** Whether the owner has blocked the other person. With a box open, the blocks of its viewer are already in it. */
  const hasBlocked = (ownerId, otherId) => {
    if (box?.viewerId === otherId) return box.blockedBy.has(ownerId);
    if (box?.viewerId === ownerId) return box.blocking.has(otherId);
    return Boolean(blockRow.get(ownerId, otherId));
  };
  /** Whether either of the two has blocked the other. */
  const blockBetween = (first, second) => box && [first, second].includes(box.viewerId)
    ? hasBlocked(first, second) || hasBlocked(second, first)
    : Boolean(eitherBlockRow.get(first, second, second, first));
  /** Whether a person's own rule lets another person see or do something. `known`: they count as a contact here without being one. */
  const allows = (ownerId, otherId, rule, known = false) => {
    if (ownerId === otherId) return true;
    if (hiddenFromBlocked.has(rule) && hasBlocked(ownerId, otherId)) return false;
    const { to, always, never } = privacyOf(ownerId).who[rule];
    if (never.includes(otherId)) return false;
    if (always.includes(otherId) || to === "everyone") return true;
    if (to === "contacts") return known || isContact(ownerId, otherId);
    if (to !== "common") return false;
    const mine = new Set(contactsOf(ownerId));
    return contactsOf(otherId).some((id) => mine.has(id));
  };
  /** A profile with what its owner keeps from this person left out. */
  const trimProfile = (ownerId, viewerId, profile) => profile && ({
    ...profile,
    ...(allows(ownerId, viewerId, "photo") ? {} : { avatarUrl: "" }),
    ...(allows(ownerId, viewerId, "bio") ? {} : { bio: "", pronouns: "" }),
  });

  /** Ids of accounts whose posts are only for their connections and followers. */
  const privateAccounts = () => {
    // With a box open, the settings of everyone are already in it.
    const rows = box
      ? [...box.settings.values()].filter((row) => row.privacy?.includes("privateAccount")).map((row) => ({ id: row.userId, json: row.privacy }))
      : database.prepare("SELECT user_id AS id, privacy_json AS json FROM user_settings WHERE privacy_json LIKE '%privateAccount%'").all();
    return new Set(rows.filter((row) => { try { return JSON.parse(row.json).privateAccount === true; } catch { return false; } }).map((row) => row.id));
  };

  // Like Telegram, hiding your own last seen or read receipts also hides other people's from you.
  const bothAllow = (firstId, secondId, key) => key === "lastSeen"
    ? allows(firstId, secondId, key) && allows(secondId, firstId, key)
    : privacyOf(firstId)[key] && privacyOf(secondId)[key];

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
    const notes = box?.notes.get(message.id);
    return {
      ...message,
      ...(notes ? { notes } : {}),
      senderName: sender?.name ?? null,
      senderId: sender?.id ?? null,
      reactions: [...reactions.values()],
      editedAt: meta?.editedAt ?? null,
      pinned: Boolean(meta?.pinnedAt),
      adult: Boolean(meta?.adultAt),
      automatic: Boolean(meta?.autoAt),
      forwardedFrom: meta?.forwardedFrom ?? null,
      // Only someone who lets their forwarded messages lead back to them can be opened from one.
      forwardedId: meta?.forwardedId && allows(meta.forwardedId, viewerId, "forwards") ? meta.forwardedId : null,
      replyTo: meta?.replyToId
        ? { id: meta.replyToId, authorName: reply?.authorName ?? "", authorId: reply?.authorId ?? "", text: reply ? reply.body || (reply.kind === "media" ? "Attachment" : reply.kind) : "Deleted message" }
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
      // The page removes a message itself when its time is up (src/utils/expiry.ts).
      ...(flags?.disappearSeconds && flags.disappearSince ? { disappearSince: flags.disappearSince } : {}),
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

  const register = ({ app, authEnabled, isConnected, emitUserChange, audienceOf }) => {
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

    // The sender marks their photos and videos as 18+. Others who have not turned on Show 18+ content see them blurred until they tap.
    app.put("/api/messages/:messageId/adult", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      if (message.senderId !== message.userId || message.kind !== "media") return response.status(403).json({ error: "Only the sender can mark their own photos and videos." });
      let ids = [];
      try { ids = JSON.parse(message.payloadJson ?? "{}")?.mediaIds ?? []; } catch { /* no files */ }
      const visual = ids.some((id) => database.prepare("SELECT 1 FROM media_files WHERE id = ? AND (mime_type LIKE 'image/%' OR mime_type LIKE 'video/%') AND original_name NOT LIKE 'sticker-%' AND original_name NOT LIKE 'videonote-%'").get(id));
      if (!visual) return response.status(400).json({ error: "Only photos and videos can be marked 18+." });
      const adult = request.body.adult === true;
      setMeta(message.id, "adult_at", adult ? new Date().toISOString() : null);
      changed(message);
      response.json({ adult });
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
      if (payload.once) return response.status(400).json({ error: "A view-once photo cannot be forwarded." });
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
          database.prepare("INSERT INTO media_files (id, owner_id, recipient_id, original_name, mime_type, byte_size, storage_name, created_at, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .run(id, message.userId, recipientId, media.original_name, media.mime_type, media.byte_size, storageName, createdAt, media.width, media.height);
          mediaIds.push(id);
        }
        payload = { mediaIds };
      }
      // Whoever gets it has read the chat up to here, and whoever sends it has read it to the end.
      const previous = database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)")
        .get(message.userId, recipientId, recipientId, message.userId).id;
      database.prepare("INSERT OR IGNORE INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)").run(recipientId, message.userId, previous, createdAt);
      const id = Number(database.prepare("INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json) VALUES (?, ?, ?, ?, ?, ?)")
        .run(message.userId, recipientId, message.body, createdAt, message.kind, Object.keys(payload).length ? JSON.stringify(payload) : null).lastInsertRowid);
      database.prepare(`
        INSERT INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at
      `).run(message.userId, recipientId, id, createdAt);
      const before = metaRow.get(message.id);
      const author = database.prepare("SELECT name FROM users WHERE id = ?").get(message.senderId)?.name ?? "";
      setMeta(id, "forwarded_from", before?.forwardedFrom ?? author);
      setMeta(id, "forwarded_id", before?.forwardedFrom ? before.forwardedId ?? null : message.senderId);
      emitUserChange([message.userId, recipientId], "message", { messageId: id, senderId: message.userId, recipientId, body: message.body, kind: message.kind, createdAt });
      request.app.locals.pushMessage?.({ id, senderId: message.userId, recipientId, kind: message.kind, body: message.body, payload });
      request.app.locals.automationAnswer?.(message.userId, recipientId);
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
      // The files and the saved settings are read together: one trip to the database.
      const [files, [saved]] = readMany([
        ["SELECT mime_type AS type, byte_size AS bytes FROM media_files WHERE owner_id = ? OR recipient_id = ?", [userId, userId]],
        ["SELECT privacy_json AS privacy, extras_json AS extras FROM user_settings WHERE user_id = ?", [userId]],
      ]);
      for (const media of files) {
        const key = media.type.startsWith("image/") ? "photos" : media.type.startsWith("video/") ? "videos" : media.type.startsWith("audio/") ? "voice" : "files";
        usage[key] += media.bytes;
      }
      response.json({ privacy: privacyFrom(saved?.privacy), extras: extrasFrom(saved?.extras), usage });
    });

    app.put("/api/settings", (request, response) => {
      const userId = actor(request);
      if (!database.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) return response.status(400).json({ error: "A valid userId is required." });
      const privacy = privacyOf(userId);
      const wanted = request.body.privacy ?? {};
      for (const key of Object.keys(defaultPrivacy)) if (typeof wanted[key] === "boolean") privacy[key] = wanted[key];
      if (typeof wanted.lastSeen === "boolean" && !wanted.who?.lastSeen) privacy.who.lastSeen.to = wanted.lastSeen ? "everyone" : "nobody";
      for (const [rule, choices] of Object.entries(privacyRules)) {
        const next = wanted.who?.[rule];
        if (!next || typeof next !== "object") continue;
        if (!choices.includes(next.to)) return response.status(400).json({ error: "Choose one of the answers in the list." });
        const never = idList(next.never).filter((id) => id !== userId);
        privacy.who[rule] = { to: next.to, always: idList(next.always).filter((id) => id !== userId && !never.includes(id)), never };
      }
      privacy.lastSeen = privacy.who.lastSeen.to !== "nobody";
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
      // Everyone who can see this person somewhere sees the change at once.
      emitUserChange(request.body.privacy ? audienceOf(userId) : [userId, ...contactsOf(userId)], "privacy");
      response.json({ privacy, extras });
    });
    return { findMessage };
  };

  const isMuted = (userId, chatId) => {
    const flags = flagsRow.get(userId, chatId);
    return Boolean(flags?.muted) && (!flags.mutedUntil || flags.mutedUntil > new Date().toISOString());
  };

  return { register, boxQueries, messageQueries, replyQueries, openBox, openBoxFor, closeBox, isMuted, decorate, decorateChat, decoratePerson, privacyOf, allows, hasBlocked, blockBetween, trimProfile, privateAccounts, setReply, extrasOf, canSeeStory, expireStatement, expireDisappearing, startTimer };
}
