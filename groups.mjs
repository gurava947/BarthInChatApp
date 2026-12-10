// Group chats, Saved Messages, blocking, reports and signed-in devices.
// A group is stored as a placeholder row in `users`, so messages, media, reactions, replies,
// pins and chat settings work for it without a second set of tables.
import { createHash, randomUUID } from "node:crypto";

export const groupEmailDomain = "@groups.invalid";
const reportReasons = ["I don't like it", "Child abuse", "Violence", "Illegal goods and services", "Illegal adult content", "Personal data", "Scam or fraud", "Copyright", "Spam", "Other"];

export function createGroups({ database }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_groups (
      id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('group', 'saved'))
    );
    CREATE TABLE IF NOT EXISTS group_members (
      group_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (group_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS blocks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, blocked_id)
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS devices (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      last_active TEXT NOT NULL,
      PRIMARY KEY (user_id, session_id)
    );
    CREATE INDEX IF NOT EXISTS messages_recipient_idx ON messages(recipient_id, id);
    CREATE INDEX IF NOT EXISTS messages_pair_idx ON messages(sender_id, recipient_id, id);
  `);

  const groupRow = database.prepare("SELECT id, owner_id AS ownerId, kind FROM chat_groups WHERE id = ?");
  const memberRow = database.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?");
  const memberRows = database.prepare("SELECT users.id, users.name FROM group_members JOIN users ON users.id = group_members.user_id WHERE group_id = ? ORDER BY users.name COLLATE NOCASE");
  const blockRow = database.prepare("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?");
  const connectionRow = database.prepare("SELECT 1 FROM connections WHERE user_a_id = ? AND user_b_id = ?");

  // While one page of chats is put together, its groups and blocks are read once (see features.mjs).
  let box = null;
  const openBox = (userId) => {
    const members = new Map();
    for (const row of database.prepare("SELECT group_members.group_id AS groupId, users.id, users.name FROM group_members JOIN users ON users.id = group_members.user_id WHERE group_members.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?) ORDER BY users.name COLLATE NOCASE").all(userId)) {
      members.set(row.groupId, [...(members.get(row.groupId) ?? []), { id: row.id, name: row.name }]);
    }
    box = {
      members,
      groups: new Map(database.prepare("SELECT chat_groups.id, chat_groups.owner_id AS ownerId, chat_groups.kind FROM chat_groups JOIN group_members ON group_members.group_id = chat_groups.id WHERE group_members.user_id = ?").all(userId).map((row) => [row.id, row])),
      blocks: new Set(database.prepare("SELECT user_id AS userId, blocked_id AS blockedId FROM blocks WHERE user_id = ? OR blocked_id = ?").all(userId, userId).map((row) => `${row.userId} ${row.blockedId}`)),
    };
  };
  const closeBox = () => { box = null; };
  const groupOf = (id) => (box ? box.groups.get(id) : groupRow.get(id)) ?? null;
  const isMember = (groupId, userId) => Boolean(memberRow.get(groupId, userId));
  const hasBlocked = (userId, otherId) => box ? box.blocks.has(`${userId} ${otherId}`) : Boolean(blockRow.get(userId, otherId));
  // A conversation that exists, whether or not either side has since blocked the other.
  const isLinked = (first, second) => {
    if (groupOf(second)) return isMember(second, first);
    if (groupOf(first)) return isMember(first, second);
    return Boolean(connectionRow.get(...[first, second].sort()));
  };
  const canTalk = (first, second) => isLinked(first, second) && !hasBlocked(first, second) && !hasBlocked(second, first);
  const audience = (id) => groupOf(id) ? memberRows.all(id).map((member) => member.id) : [id];

  const chatsOf = (userId) => database.prepare(`
    SELECT users.id, users.email, users.name, users.created_at AS createdAt, NULL AS lastSeenAt
    FROM group_members JOIN users ON users.id = group_members.group_id
    WHERE group_members.user_id = ? ORDER BY users.name COLLATE NOCASE
  `).all(userId);

  const decorateChat = (chat, userId) => {
    const group = groupOf(chat.id);
    if (!group) return { ...chat, blocked: hasBlocked(userId, chat.id), unavailable: hasBlocked(chat.id, userId) };
    return {
      ...chat,
      email: "",
      online: false,
      presenceHidden: true,
      peerLastReadMessageId: 0,
      group: { kind: group.kind, ownerId: group.ownerId, members: box ? box.members.get(chat.id) ?? [] : memberRows.all(chat.id) },
    };
  };

  const removeOrphans = () => database.prepare(`DELETE FROM users WHERE email LIKE '%${groupEmailDomain}' AND id NOT IN (SELECT id FROM chat_groups)`).run();

  const createChat = (id, name, ownerId, kind, memberIds) => {
    const now = new Date().toISOString();
    database.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").run(id, `${id}${groupEmailDomain}`, name, now);
    database.prepare("INSERT INTO chat_groups (id, owner_id, kind) VALUES (?, ?, ?)").run(id, ownerId, kind);
    for (const memberId of memberIds) database.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)").run(id, memberId);
  };

  const leave = (groupId, userId) => {
    const group = groupOf(groupId);
    database.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").run(groupId, userId);
    const next = memberRows.all(groupId)[0];
    if (!next) database.prepare("DELETE FROM users WHERE id = ?").run(groupId);
    else if (group?.ownerId === userId) database.prepare("UPDATE chat_groups SET owner_id = ? WHERE id = ?").run(next.id, groupId);
  };

  const trackDevice = (userId, sessionId, agent) => {
    const id = sessionId || createHash("sha1").update(agent).digest("hex").slice(0, 16);
    database.prepare(`
      INSERT INTO devices (user_id, session_id, agent, last_active) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, session_id) DO UPDATE SET agent = excluded.agent, last_active = excluded.last_active
    `).run(userId, id, agent.slice(0, 300), new Date().toISOString());
    return id;
  };

  const register = ({ app, authEnabled, emitUserChange, claims, hideConversation }) => {
    const actor = (request) => request.authenticatedLocalUserId
      ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");
    const known = (id) => Boolean(id && database.prepare("SELECT 1 FROM users WHERE id = ?").get(id));
    const sessionOf = (request) => claims(request.authenticatedAccessToken ?? "")?.session_id;

    app.use("/api", (request, _response, next) => {
      const userId = actor(request);
      if (known(userId)) request.deviceId = trackDevice(userId, sessionOf(request), request.get("user-agent") ?? "Unknown device");
      next();
    });

    app.post("/api/saved", (request, response) => {
      const userId = actor(request);
      if (!known(userId)) return response.status(400).json({ error: "A valid account is required." });
      const id = `saved-${userId}`;
      if (!groupOf(id)) createChat(id, "Saved Messages", userId, "saved", [userId]);
      emitUserChange([userId], "connection");
      response.json({ id });
    });

    app.post("/api/groups", (request, response) => {
      const userId = actor(request);
      const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
      const members = Array.isArray(request.body.memberIds) ? [...new Set(request.body.memberIds)] : [];
      if (!name || name.length > 60) return response.status(400).json({ error: "Enter a group name of 1–60 characters." });
      if (!members.length || members.length > 50 || members.some((id) => typeof id !== "string" || groupOf(id) || !canTalk(userId, id))) {
        return response.status(403).json({ error: "Add 1–50 of your connections." });
      }
      const id = `group-${randomUUID()}`;
      createChat(id, name, userId, "group", [userId, ...members]);
      emitUserChange([userId, ...members], "connection");
      response.status(201).json({ id });
    });

    app.put("/api/blocks/:contactId", (request, response) => {
      const userId = actor(request);
      const peerId = request.params.contactId;
      if (!known(userId) || !known(peerId) || userId === peerId || groupOf(peerId)) return response.status(400).json({ error: "Choose a person to block." });
      if (request.body.blocked === true) database.prepare("INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)").run(userId, peerId);
      else database.prepare("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").run(userId, peerId);
      emitUserChange([userId, peerId], "connection");
      response.json({ blocked: request.body.blocked === true });
    });

    app.post("/api/reports", (request, response) => {
      const userId = actor(request);
      const { targetId, reason } = request.body;
      const details = typeof request.body.details === "string" ? request.body.details.trim().slice(0, 1000) : "";
      const postId = String(targetId ?? "").startsWith("post:") ? String(targetId).slice(5) : "";
      const validTarget = postId ? Boolean(database.prepare("SELECT 1 AS found FROM posts WHERE id = ?").get(postId)) : isLinked(userId, String(targetId));
      if (!reportReasons.includes(reason) || !validTarget) return response.status(400).json({ error: "Choose a conversation and a reason." });
      database.prepare("INSERT INTO reports (reporter_id, target_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(userId, targetId, reason, details, new Date().toISOString());
      response.status(201).json({ reported: true });
    });

    app.delete("/api/chats/:contactId/history", (request, response) => {
      const userId = actor(request);
      const peerId = request.params.contactId;
      if (!isLinked(userId, peerId)) return response.status(403).json({ error: "This conversation is not available." });
      const hidden = hideConversation(userId, peerId, Boolean(groupOf(peerId)));
      emitUserChange([userId], "storage");
      response.json({ hidden });
    });

    // "Delete for me": works for messages from either side.
    app.post("/api/messages/hide", (request, response) => {
      const userId = actor(request);
      const ids = Array.isArray(request.body.messageIds) ? request.body.messageIds.filter(Number.isSafeInteger).slice(0, 200) : [];
      let hidden = 0;
      for (const id of ids) {
        const message = database.prepare("SELECT sender_id AS senderId, recipient_id AS recipientId FROM messages WHERE id = ?").get(id);
        if (!message || !(message.senderId === userId || message.recipientId === userId || isMember(message.recipientId, userId))) continue;
        hidden += Number(database.prepare("INSERT OR IGNORE INTO hidden_messages (user_id, message_id, hidden_at) VALUES (?, ?, ?)").run(userId, id, new Date().toISOString()).changes);
      }
      emitUserChange([userId], "storage");
      response.json({ hidden });
    });

    app.get("/api/account/overview", (request, response) => {
      const userId = actor(request);
      if (!known(userId)) return response.status(400).json({ error: "A valid account is required." });
      response.json({
        blocked: database.prepare("SELECT users.id, users.name FROM blocks JOIN users ON users.id = blocks.blocked_id WHERE blocks.user_id = ? ORDER BY users.name").all(userId),
        devices: database.prepare("SELECT session_id AS id, agent, last_active AS lastActive FROM devices WHERE user_id = ? ORDER BY last_active DESC LIMIT 10").all(userId)
          .map((device) => ({ ...device, current: device.id === request.deviceId })),
      });
    });

    app.delete("/api/devices/others", (request, response) => {
      const userId = actor(request);
      database.prepare("DELETE FROM devices WHERE user_id = ? AND session_id != ?").run(userId, request.deviceId ?? "");
      response.json({ cleared: true });
    });
  };

  return { register, openBox, closeBox, groupOf, isMember, isLinked, canTalk, hasBlocked, audience, chatsOf, decorateChat, leave, removeOrphans };
}
