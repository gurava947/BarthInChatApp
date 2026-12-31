// Group chats, Saved Messages, blocking and reports.
// Groups are out of INChat for now: without `enabled` nothing of them is shown, made, joined or written to. What they hold
// stays in the database and is there again once they are turned on (INCHAT_GROUPS=1 for the server and for the build).
// A group is stored as a placeholder row in `users`, so messages, media, reactions, replies,
// pins and chat settings work for it without a second set of tables.
import { randomUUID } from "node:crypto";

export const groupEmailDomain = "@groups.invalid";
/** What an admin of a group can be allowed to do. The owner may do all of it, and alone makes admins. */
const rightNames = ["info", "add", "remove", "delete", "rules"];
/** Who may write, send photos and files, and add people: everyone in the group, or its admins only. */
const usualRules = { write: "everyone", media: "everyone", add: "admins" };
const parse = (json, fallback) => { try { return JSON.parse(json) ?? fallback; } catch { return fallback; } };
const reportReasons = ["I don't like it", "Child abuse", "Violence", "Illegal goods and services", "Illegal adult content", "Personal data", "Scam or fraud", "Copyright", "Spam", "Other"];

const gone = { error: "Groups are not a part of INChat now.", code: "groups_off" };

export function createGroups({ database, enabled = true }) {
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
    CREATE TABLE IF NOT EXISTS folder_links (
      code TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      group_ids TEXT NOT NULL,
      created_at TEXT NOT NULL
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
    -- Chats the admin opened with someone who was not asked (server/admin.mjs). They carry messages and nothing else:
    -- no stories, no posts of a private account, no calls. The two ids stand in order, like in connections.
    CREATE TABLE IF NOT EXISTS admin_chats (
      user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_a_id, user_b_id)
    );
    CREATE INDEX IF NOT EXISTS messages_recipient_idx ON messages(recipient_id, id);
  `);

  // `rights`: null for a member, and for an admin the list of what they may do.
  for (const [table, column] of [["group_members", "rights_json"], ["chat_groups", "rules_json"]]) {
    if (!database.prepare(`PRAGMA table_info(${table})`).all().some((one) => one.name === column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
  }

  const groupRow = database.prepare("SELECT id, owner_id AS ownerId, kind, rules_json AS rules FROM chat_groups WHERE id = ?");
  const memberRow = database.prepare("SELECT rights_json AS rights FROM group_members WHERE group_id = ? AND user_id = ?");
  const memberRows = database.prepare("SELECT users.id, users.name, group_members.rights_json AS rights FROM group_members JOIN users ON users.id = group_members.user_id WHERE group_id = ? ORDER BY users.name COLLATE NOCASE");
  const blockRow = database.prepare("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?");
  const connectionRow = database.prepare("SELECT 1 FROM connections WHERE user_a_id = ? AND user_b_id = ?");
  const adminChatRow = database.prepare("SELECT 1 FROM admin_chats WHERE user_a_id = ? AND user_b_id = ?");

  // While one page of chats is put together, its groups and blocks are read once (see features.mjs).
  let box = null;
  /** What the box holds, as a plan for readRound (server/reads.mjs), so a page can ask for it together with the rest. */
  const boxQueries = (userId) => ({
    groupMembers: [["SELECT group_members.group_id AS groupId, users.id, users.name, group_members.rights_json AS rights FROM group_members JOIN users ON users.id = group_members.user_id WHERE group_members.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?) ORDER BY users.name COLLATE NOCASE", [userId]]],
    groupRows: [["SELECT chat_groups.id, chat_groups.owner_id AS ownerId, chat_groups.kind, chat_groups.rules_json AS rules FROM chat_groups JOIN group_members ON group_members.group_id = chat_groups.id WHERE group_members.user_id = ?", [userId]]],
    groupBlocks: [["SELECT user_id AS userId, blocked_id AS blockedId FROM blocks WHERE user_id = ? OR blocked_id = ?", [userId, userId]]],
  });
  /** rows: the answers to boxQueries. */
  const openBox = (rows) => {
    const members = new Map();
    for (const row of rows.groupMembers) members.set(row.groupId, [...(members.get(row.groupId) ?? []), { id: row.id, name: row.name, rights: row.rights }]);
    box = {
      members,
      groups: new Map(rows.groupRows.map((row) => [row.id, row])),
      blocks: new Set(rows.groupBlocks.map((row) => `${row.userId} ${row.blockedId}`)),
    };
  };
  const closeBox = () => { box = null; };
  const groupOf = (id) => (box ? box.groups.get(id) : groupRow.get(id)) ?? null;
  const isMember = (groupId, userId) => Boolean(memberRow.get(groupId, userId));
  const hasBlocked = (userId, otherId) => box ? box.blocks.has(`${userId} ${otherId}`) : Boolean(blockRow.get(userId, otherId));
  // A conversation that exists, whether or not either side has since blocked the other.
  const isLinked = (first, second) => {
    for (const [id, other] of [[second, first], [first, second]]) {
      const group = groupOf(id);
      if (group) return (enabled || group.kind === "saved") && isMember(id, other);
    }
    const pair = [first, second].sort();
    return Boolean(connectionRow.get(...pair) ?? adminChatRow.get(...pair));
  };
  const canTalk = (first, second) => isLinked(first, second) && !hasBlocked(first, second) && !hasBlocked(second, first);
  /** Both said yes to each other, and neither has blocked the other since. A chat the admin opened alone is not that. */
  const areFriends = (first, second) => Boolean(connectionRow.get(...[first, second].sort())) && !hasBlocked(first, second) && !hasBlocked(second, first);
  const rulesOf = (group) => ({ ...usualRules, ...parse(group.rules, {}) });
  /** Whether this person may do this in this group. */
  const may = (userId, groupId, right) => {
    const group = groupOf(groupId);
    if (group?.kind !== "group") return false;
    if (group.ownerId === userId) return true;
    const member = memberRow.get(groupId, userId);
    return Boolean(member) && (parse(member.rights, []).includes(right) || right === "add" && rulesOf(group).add === "everyone");
  };
  /** Why this person may not send this to this chat, or null. Outside groups everything goes as the connection says. */
  const refusal = (userId, chatId, withFiles = false) => {
    const group = typeof userId === "string" && typeof chatId === "string" ? groupOf(chatId) : null;
    if (group?.kind !== "group") return null;
    const { write, media } = rulesOf(group);
    if (write === "everyone" && (media === "everyone" || !withFiles)) return null;
    if (group.ownerId === userId || memberRow.get(chatId, userId)?.rights) return null;
    return write === "admins" ? { error: "Only admins write in this group.", code: "admins_only" } : { error: "Only admins send photos and files in this group.", code: "admins_only_files" };
  };
  const audience = (id) => groupOf(id) ? memberRows.all(id).map((member) => member.id) : [id];

  const chatsQuery = (userId, hiddenToo = false) => [`
    SELECT users.id, users.name, users.created_at AS createdAt, NULL AS lastSeenAt
    FROM group_members JOIN users ON users.id = group_members.group_id
    WHERE group_members.user_id = ? ${enabled || hiddenToo ? "" : "AND users.id IN (SELECT id FROM chat_groups WHERE kind = 'saved')"} ORDER BY users.name COLLATE NOCASE
  `, [userId]];
  /** Every group of an account, also while groups are out of sight: an account that goes leaves them all. */
  const chatsOf = (userId) => {
    const [sql, values] = chatsQuery(userId, true);
    return database.prepare(sql).all(...values);
  };
  /** The ids of a person's groups, for use inside another query; it takes that person's id. */
  const mineSql = `SELECT group_id FROM group_members WHERE user_id = ?${enabled ? "" : " AND group_id IN (SELECT id FROM chat_groups WHERE kind = 'saved')"}`;

  const decorateChat = (chat, userId) => {
    const group = groupOf(chat.id);
    if (!group) return { ...chat, blocked: hasBlocked(userId, chat.id), unavailable: hasBlocked(chat.id, userId) };
    return {
      ...chat,
      online: false,
      presenceHidden: true,
      peerLastReadMessageId: 0,
      group: {
        kind: group.kind, ownerId: group.ownerId, ...(group.kind === "group" && { rules: rulesOf(group) }),
        members: (box ? box.members.get(chat.id) ?? [] : memberRows.all(chat.id)).map(({ id, name, rights }) => ({ id, name, ...(rights ? { admin: parse(rights, []) } : {}) })),
      },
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
    // An admin follows an owner who leaves; without one, the first by name.
    const left = memberRows.all(groupId);
    const next = left.find((member) => member.rights) ?? left[0];
    if (!next) database.prepare("DELETE FROM users WHERE id = ?").run(groupId);
    else if (group?.ownerId === userId) database.prepare("UPDATE chat_groups SET owner_id = ? WHERE id = ?").run(next.id, groupId);
    if (next && group?.ownerId === userId) database.prepare("UPDATE group_members SET rights_json = NULL WHERE group_id = ? AND user_id = ?").run(groupId, next.id);
  };

  const register = ({ app, authEnabled, emitUserChange, hideConversation, allows }) => {
    const actor = (request) => request.authenticatedLocalUserId
      ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");
    const known = (id) => Boolean(id && database.prepare("SELECT 1 FROM users WHERE id = ?").get(id));

    if (!enabled) app.use(["/api/groups", "/api/folder-links"], (_request, response) => response.status(410).json(gone));
    // ---------- Folder invite links: a folder's groups, which anyone with the link may join ----------
    const linkRow = database.prepare("SELECT code, owner_id AS ownerId, name, icon, color, group_ids AS groupIds FROM folder_links WHERE code = ?");
    const groupName = database.prepare("SELECT name FROM users WHERE id = ?");
    /** The groups of a link that still exist and that its maker still belongs to. */
    const linkGroups = (link) => {
      let ids = [];
      try { ids = JSON.parse(link.groupIds); } catch { /* none */ }
      return ids.filter((id) => isMember(id, link.ownerId) && may(link.ownerId, id, "add"));
    };
    app.post("/api/folder-links", (request, response) => {
      const userId = actor(request);
      if (!known(userId)) return response.status(400).json({ error: "A valid account is required." });
      const name = typeof request.body.name === "string" ? request.body.name.trim().slice(0, 40) : "";
      const ids = Array.isArray(request.body.groupIds) ? [...new Set(request.body.groupIds.filter((id) => typeof id === "string"))].slice(0, 100) : [];
      const groupIds = ids.filter((id) => may(userId, id, "add"));
      if (!name) return response.status(400).json({ error: "Give the folder a name first." });
      if (!groupIds.length) return response.status(400).json({ error: "Put at least one group in this folder where you may add people. Single chats are not shared." });
      if (database.prepare("SELECT COUNT(*) AS count FROM folder_links WHERE owner_id = ?").get(userId).count >= 20) return response.status(429).json({ error: "You have 20 folder links. Delete one first." });
      const code = randomUUID().replaceAll("-", "").slice(0, 16);
      const icon = typeof request.body.icon === "string" ? request.body.icon.slice(0, 20) : "";
      const color = /^#[0-9a-f]{6}$/i.test(request.body.color ?? "") ? request.body.color : "";
      database.prepare("INSERT INTO folder_links (code, owner_id, name, icon, color, group_ids, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(code, userId, name, icon, color, JSON.stringify(groupIds), new Date().toISOString());
      response.status(201).json({ code, groups: groupIds.length });
    });
    app.get("/api/folder-links/:code", (request, response) => {
      const userId = actor(request);
      const link = known(userId) ? linkRow.get(String(request.params.code)) : null;
      if (!link || hasBlocked(link.ownerId, userId)) return response.status(404).json({ error: "This folder link does not work any more." });
      response.json({
        code: link.code, name: link.name, icon: link.icon, color: link.color, mine: link.ownerId === userId,
        from: groupName.get(link.ownerId)?.name ?? "",
        groups: linkGroups(link).map((id) => ({ id, name: groupName.get(id)?.name ?? "Group", members: memberRows.all(id).length, joined: isMember(id, userId) })),
      });
    });
    app.post("/api/folder-links/:code/join", (request, response) => {
      const userId = actor(request);
      const link = known(userId) ? linkRow.get(String(request.params.code)) : null;
      if (!link || hasBlocked(link.ownerId, userId)) return response.status(404).json({ error: "This folder link does not work any more." });
      const offered = linkGroups(link);
      const wanted = Array.isArray(request.body.groupIds) ? request.body.groupIds.filter((id) => offered.includes(id)) : offered;
      const joined = [];
      for (const id of wanted) {
        if (isMember(id, userId)) continue;
        database.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)").run(id, userId);
        joined.push(id);
        emitUserChange(memberRows.all(id).map((member) => member.id), "connection");
      }
      response.json({ joined, groupIds: wanted });
    });
    app.get("/api/folder-links", (request, response) => {
      const userId = actor(request);
      if (!known(userId)) return response.status(400).json({ error: "A valid account is required." });
      response.json({ links: database.prepare("SELECT code, name, group_ids AS groupIds, created_at AS createdAt FROM folder_links WHERE owner_id = ? ORDER BY created_at DESC").all(userId)
        .map((link) => ({ code: link.code, name: link.name, createdAt: link.createdAt, groups: linkGroups({ ...link, ownerId: userId }).length })) });
    });
    app.delete("/api/folder-links/:code", (request, response) => {
      const userId = actor(request);
      const done = database.prepare("DELETE FROM folder_links WHERE code = ? AND owner_id = ?").run(String(request.params.code), userId);
      if (!done.changes) return response.status(404).json({ error: "That link is already gone." });
      response.json({ deleted: true });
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
      const unwilling = members.filter((id) => !allows(id, userId, "groups")).map((id) => database.prepare("SELECT name FROM users WHERE id = ?").get(id).name);
      if (unwilling.length) return response.status(403).json({ error: `${unwilling.join(", ")} cannot be added to groups.` });
      const id = `group-${randomUUID()}`;
      createChat(id, name, userId, "group", [userId, ...members]);
      emitUserChange([userId, ...members], "connection");
      response.status(201).json({ id });
    });

    // ---------- Changing a group: by its owner, and by the admins that were given the right ----------
    const mostMembers = 200;
    /** The group of this request when the account may do this in it; otherwise the answer has been sent. "own": its owner alone. */
    const groupFor = (request, response, right) => {
      const userId = actor(request);
      const group = groupOf(request.params.groupId);
      if (group?.kind !== "group" || !isMember(group.id, userId)) return void response.status(404).json({ error: "This group is not available." });
      if (right === "own" ? group.ownerId !== userId : !may(userId, group.id, right)) return void response.status(403).json({ error: "Only the owner of the group can change it." });
      return { id: group.id, userId, ownerId: group.ownerId, rules: rulesOf(group) };
    };
    const membersOf = (id) => memberRows.all(id).map((member) => member.id);
    app.patch("/api/groups/:groupId", (request, response) => {
      const group = groupFor(request, response, "info");
      if (!group) return;
      const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
      if (!name || name.length > 60) return response.status(400).json({ error: "Enter a group name of 1–60 characters." });
      database.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, group.id);
      emitUserChange(membersOf(group.id), "connection");
      response.json({ name });
    });
    // A person becomes an admin, or gets other rights.
    app.put("/api/groups/:groupId/admins/:memberId", (request, response) => {
      const group = groupFor(request, response, "own");
      if (!group) return;
      const { memberId } = request.params;
      if (memberId === group.userId) return response.status(400).json({ error: "The owner has every right already." });
      if (!isMember(group.id, memberId)) return response.status(404).json({ error: "This person is not in the group." });
      const rights = rightNames.filter((right) => Array.isArray(request.body.rights) && request.body.rights.includes(right));
      database.prepare("UPDATE group_members SET rights_json = ? WHERE group_id = ? AND user_id = ?").run(JSON.stringify(rights), group.id, memberId);
      emitUserChange(membersOf(group.id), "connection");
      response.json({ rights });
    });
    app.delete("/api/groups/:groupId/admins/:memberId", (request, response) => {
      const group = groupFor(request, response, "own");
      if (!group) return;
      database.prepare("UPDATE group_members SET rights_json = NULL WHERE group_id = ? AND user_id = ?").run(group.id, request.params.memberId);
      emitUserChange(membersOf(group.id), "connection");
      response.json({ rights: null });
    });
    app.put("/api/groups/:groupId/rules", (request, response) => {
      const group = groupFor(request, response, "rules");
      if (!group) return;
      const rules = { ...group.rules };
      for (const name of Object.keys(usualRules)) if (request.body[name] !== undefined) {
        if (!["everyone", "admins"].includes(request.body[name])) return response.status(400).json({ error: "Choose everyone or admins." });
        rules[name] = request.body[name];
      }
      database.prepare("UPDATE chat_groups SET rules_json = ? WHERE id = ?").run(JSON.stringify(rules), group.id);
      emitUserChange(membersOf(group.id), "connection");
      response.json({ rules });
    });
    app.post("/api/groups/:groupId/members", (request, response) => {
      const group = groupFor(request, response, "add");
      if (!group) return;
      const already = membersOf(group.id);
      const wanted = [...new Set(Array.isArray(request.body.memberIds) ? request.body.memberIds : [])].filter((id) => !already.includes(id));
      if (!wanted.length || wanted.length > 50 || wanted.some((id) => typeof id !== "string" || groupOf(id) || !canTalk(group.userId, id))) {
        return response.status(403).json({ error: "Add 1–50 of your connections." });
      }
      if (already.length + wanted.length > mostMembers) return response.status(400).json({ error: `A group can have up to ${mostMembers} people.` });
      const unwilling = wanted.filter((id) => !allows(id, group.userId, "groups")).map((id) => groupName.get(id).name);
      if (unwilling.length) return response.status(403).json({ error: `${unwilling.join(", ")} cannot be added to groups.` });
      for (const id of wanted) {
        // What was said before they came stays with those who were there.
        hideConversation(id, group.id);
        database.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)").run(group.id, id);
      }
      emitUserChange(membersOf(group.id), "connection");
      response.json({ added: wanted });
    });
    app.delete("/api/groups/:groupId/members/:memberId", (request, response) => {
      const group = groupFor(request, response, "remove");
      if (!group) return;
      const { memberId } = request.params;
      if (memberId === group.userId) return response.status(400).json({ error: "Leave the group to take yourself out." });
      const member = memberRow.get(group.id, memberId);
      if (!member) return response.status(404).json({ error: "This person is not in the group." });
      if (group.userId !== group.ownerId && (memberId === group.ownerId || member.rights)) return response.status(403).json({ error: "Only the owner takes an admin out of the group." });
      const before = membersOf(group.id);
      leave(group.id, memberId);
      emitUserChange(before, "connection");
      response.json({ removed: memberId });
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

    app.get("/api/account/overview", (request, response) => {
      const userId = actor(request);
      if (!known(userId)) return response.status(400).json({ error: "A valid account is required." });
      response.json({
        blocked: database.prepare("SELECT users.id, users.name FROM blocks JOIN users ON users.id = blocks.blocked_id WHERE blocks.user_id = ? ORDER BY users.name").all(userId),
      });
    });
  };

  return { register, enabled, mineSql, boxQueries, openBox, closeBox, groupOf, isMember, isLinked, canTalk, areFriends, may, refusal, hasBlocked, audience, chatsQuery, chatsOf, decorateChat, leave, removeOrphans };
}
