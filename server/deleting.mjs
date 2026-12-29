// Deleting messages, calls and whole chats. What nobody in the chat can see any more is not kept anywhere: its rows, its
// files and its place on the map go. The other side is told which animation the one who deleted chose.
const effects = ["dust", "slide", "shatter", "crumple", "pop", "none"];
const parse = (json) => { try { return JSON.parse(json ?? "{}") ?? {}; } catch { return {}; } };

export function createDeleting({ database, groups, emitUserChange, emitToChat, cleanupMedia }) {
  const columns = "SELECT id, sender_id AS senderId, recipient_id AS recipientId, content_type AS kind, metadata_json AS payloadJson FROM messages";
  const between = "((messages.sender_id = ? AND messages.recipient_id = ?) OR (messages.sender_id = ? AND messages.recipient_id = ?))";
  /** The messages of one chat, as a condition and its values. */
  const ofChat = (userId, peerId) => groups.groupOf(peerId) ? ["messages.recipient_id = ?", [peerId]] : [between, [userId, peerId, peerId, userId]];
  // Everyone who could see it has taken it off their side: both people, or every member of the group.
  const seenByNobody = `CASE WHEN EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = messages.recipient_id)
    THEN NOT EXISTS (SELECT 1 FROM group_members WHERE group_members.group_id = messages.recipient_id
      AND NOT EXISTS (SELECT 1 FROM hidden_messages WHERE hidden_messages.message_id = messages.id AND hidden_messages.user_id = group_members.user_id))
    ELSE (SELECT COUNT(*) FROM hidden_messages WHERE hidden_messages.message_id = messages.id AND hidden_messages.user_id IN (messages.sender_id, messages.recipient_id)) = 2 END`;
  const effectOf = (value) => effects.includes(value) ? { effect: value } : {};

  /** Takes messages off the server: the rows (what hangs on them goes along), their files, and a place that was shared. */
  function erase(messages) {
    for (let at = 0; at < messages.length; at += 400) {
      const part = messages.slice(at, at + 400);
      database.prepare(`DELETE FROM messages WHERE id IN (${part.map(() => "?").join(", ")})`).run(...part.map((message) => message.id));
    }
    const files = new Set();
    for (const message of messages) {
      const payload = parse(message.payloadJson);
      for (const mediaId of payload.mediaIds ?? []) files.add(mediaId);
      if (message.kind !== "location" || !payload.shareId) continue;
      const { changes } = database.prepare("UPDATE live_location_shares SET revoked_at = ?, latitude = NULL, longitude = NULL, accuracy = NULL WHERE id = ? AND revoked_at IS NULL")
        .run(new Date().toISOString(), payload.shareId);
      if (changes) emitToChat(message.recipientId, "location:revoked", { id: payload.shareId, senderId: message.senderId });
    }
    for (const mediaId of files) {
      const owner = database.prepare("SELECT owner_id AS ownerId FROM media_files WHERE id = ?").get(mediaId);
      if (owner) cleanupMedia(mediaId, owner.ownerId);
    }
  }
  const hide = (userId, [where, values]) => Number(database.prepare(`INSERT OR IGNORE INTO hidden_messages (user_id, message_id, hidden_at) SELECT ?, id, ? FROM messages WHERE ${where}`)
    .run(userId, new Date().toISOString(), ...values).changes);
  /** Of these messages, the ones that are on nobody's side any more. */
  const dropUnseen = ([where, values]) => erase(database.prepare(`${columns} WHERE ${where} AND ${seenByNobody}`).all(...values));

  /** Takes a whole chat off one person's side. */
  function hideConversation(userId, peerId) {
    const chat = ofChat(userId, peerId);
    const hidden = hide(userId, chat);
    dropUnseen(chat);
    return hidden;
  }
  // Each side of a call clears it from its own history, or, when it asks for that, from the other side's as well (as deleting
  // a whole chat does). Once it is gone on both sides, nothing of it is kept.
  function dropHiddenCalls(userId) {
    database.prepare(`
      DELETE FROM calls WHERE (caller_id = ? OR recipient_id = ?) AND status NOT IN ('ringing', 'active')
        AND (SELECT COUNT(*) FROM hidden_calls WHERE hidden_calls.call_id = calls.id AND hidden_calls.user_id IN (calls.caller_id, calls.recipient_id)) = 2
    `).run(userId, userId);
  }
  /** Everything this person can see leaves their side. */
  function hideAll(userId) {
    const all = ["(messages.sender_id = ? OR messages.recipient_id = ? OR messages.recipient_id IN (SELECT group_id FROM group_members WHERE user_id = ?))", [userId, userId, userId]];
    const hidden = hide(userId, all);
    dropUnseen(all);
    return hidden;
  }

  function register({ app, actor }) {
    // One's own message goes from every side. In a chat of two, `everyone` takes the other person's message from both as well.
    // In a group the owner, and the admins with that right, take away what others wrote.
    const mayDelete = (message, userId, everyone) => message.senderId === userId
      || everyone && (message.recipientId === userId ? groups.isLinked(userId, message.senderId) : groups.may(userId, message.recipientId, "delete"));
    app.delete("/api/messages/:messageId", (request, response) => {
      const userId = actor(request);
      const messageId = Number(request.params.messageId);
      if (!Number.isSafeInteger(messageId) || !userId) return response.status(400).json({ error: "A valid messageId and userId are required." });
      const message = database.prepare(`${columns} WHERE id = ?`).get(messageId);
      if (!message || !mayDelete(message, userId, request.query.everyone === "1")) return response.status(404).json({ error: "Message not found for this account." });
      erase([message]);
      emitUserChange([message.senderId, message.recipientId], "message", { messageId, ...effectOf(request.query.effect) });
      response.json({ deleted: true });
    });

    /** Several at once. What is gone already, or not this person's to delete, is left out. Everyone in a chat hears of them together. */
    app.post("/api/messages/delete", (request, response) => {
      const userId = actor(request);
      const ids = [...new Set(Array.isArray(request.body?.messageIds) ? request.body.messageIds.filter(Number.isSafeInteger) : [])].slice(0, 200);
      const found = userId && ids.length ? database.prepare(`${columns} WHERE id IN (${ids.map(() => "?").join(", ")})`).all(...ids) : [];
      const mine = found.filter((message) => mayDelete(message, userId, request.body.everyone === true));
      erase(mine);
      const chats = new Map();
      for (const message of mine) {
        const key = groups.groupOf(message.recipientId) ? message.recipientId : [message.senderId, message.recipientId].sort().join(" ");
        const chat = chats.get(key) ?? { people: [message.senderId, message.recipientId], ids: [] };
        chat.ids.push(Number(message.id));
        chats.set(key, chat);
      }
      for (const { people, ids: messageIds } of chats.values()) emitUserChange(people, "message", { messageIds, ...effectOf(request.body.effect) });
      const gone = new Set(mine.map((message) => Number(message.id)));
      response.json({ deleted: ids.filter((id) => gone.has(id)) });
    });

    // "Delete for me": works for messages from either side.
    app.post("/api/messages/hide", (request, response) => {
      const userId = actor(request);
      const ids = Array.isArray(request.body.messageIds) ? request.body.messageIds.filter(Number.isSafeInteger).slice(0, 200) : [];
      const mine = ids.length ? [`messages.id IN (${ids.map(() => "?").join(", ")}) AND (messages.sender_id = ? OR messages.recipient_id = ? OR messages.recipient_id IN (SELECT group_id FROM group_members WHERE user_id = ?))`, [...ids, userId, userId, userId]] : null;
      const hidden = mine ? hide(userId, mine) : 0;
      if (mine) dropUnseen(mine);
      emitUserChange([userId], "storage");
      response.json({ hidden });
    });

    // An encrypted chat is kept, readable, on the device itself. One that was away asks which of those messages are gone.
    app.post("/api/messages/gone", (request, response) => {
      const userId = actor(request);
      const ids = Array.isArray(request.body.messageIds) ? request.body.messageIds.filter(Number.isSafeInteger).slice(0, 500) : [];
      const here = new Set(ids.length ? database.prepare(`
        SELECT id FROM messages WHERE id IN (${ids.map(() => "?").join(", ")})
          AND (sender_id = ? OR recipient_id = ? OR recipient_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
          AND NOT EXISTS (SELECT 1 FROM hidden_messages WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id)
      `).all(...ids, userId, userId, userId, userId).map((row) => Number(row.id)) : []);
      response.json({ gone: ids.filter((id) => !here.has(id)) });
    });

    // Clears a chat, with its calls: from one's own side, or in a chat of two from both.
    app.delete("/api/chats/:contactId/history", (request, response) => {
      const userId = actor(request);
      const peerId = request.params.contactId;
      const everyone = request.body?.everyone === true;
      if (!groups.isLinked(userId, peerId)) return response.status(403).json({ error: "This conversation is not available." });
      if (everyone && groups.groupOf(peerId)) return response.status(400).json({ error: "A group can only be cleared on your own side." });
      const pair = [userId, peerId, peerId, userId];
      const ended = "((caller_id = ? AND recipient_id = ?) OR (caller_id = ? AND recipient_id = ?)) AND status NOT IN ('ringing', 'active')";
      let hidden = 0;
      if (everyone) {
        const messages = database.prepare(`${columns} WHERE ${between}`).all(...pair);
        hidden = messages.length;
        erase(messages);
        database.prepare(`DELETE FROM calls WHERE ${ended}`).run(...pair);
      } else {
        hidden = hideConversation(userId, peerId);
        database.prepare(`INSERT OR IGNORE INTO hidden_calls (user_id, call_id, hidden_at) SELECT ?, id, ? FROM calls WHERE ${ended}`).run(userId, new Date().toISOString(), ...pair);
        dropHiddenCalls(userId);
      }
      const effect = effectOf(request.body?.effect);
      emitUserChange([userId], "chat-cleared", { contactId: peerId, ...effect });
      if (everyone) emitUserChange([peerId], "chat-cleared", { contactId: userId, ...effect });
      response.json({ hidden });
    });
  }
  return { register, hideConversation, hideAll, dropHiddenCalls, effectOf };
}
