// The server's part of end-to-end encryption (docs/e2ee.md): it keeps public keys, passes sealed device messages on, and
// remembers which chats are encrypted. It never holds a private key, a recovery key or readable text, and nothing here
// may log a request body. Shapes of keys follow the Matrix client-server API, which the crypto library speaks.
const domain = ":inchat";
const matrixId = (userId) => `@${userId}${domain}`;
const accountId = (id) => typeof id === "string" && id.startsWith("@") && id.endsWith(domain) ? id.slice(1, -domain.length) : "";
const now = () => new Date().toISOString();
const parse = (json, fallback = null) => { try { return JSON.parse(json) ?? fallback; } catch { return fallback; } };
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const day = 86_400_000;
/** A device that never comes back does not fill the database: its waiting messages go after this long. */
const keepWaitingMs = 60 * day;
const mostOneTimeKeys = 200;
const pageOfEvents = 100;
const updateApp = { error: "Update INChat to write in this chat.", code: "update_app" };

/** The only shape a sealed message may have; anything readable beside it is refused. */
export function sealedEvent(value) {
  if (!isObject(value)) return null;
  const { algorithm, ciphertext, session_id: sessionId } = value;
  if (algorithm !== "m.megolm.v1.aes-sha2" || typeof ciphertext !== "string" || !/^[A-Za-z0-9+/]{40,200000}$/.test(ciphertext) || typeof sessionId !== "string" || !/^[A-Za-z0-9+/]{43}$/.test(sessionId)) return null;
  return { algorithm, ciphertext, session_id: sessionId };
}

export function createE2ee({ database, enabled = process.env.INCHAT_E2EE === "1" }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS e2ee_devices (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL,
      keys_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, device_id)
    );
    CREATE TABLE IF NOT EXISTS e2ee_one_time_keys (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL,
      key_id TEXT NOT NULL,
      key_json TEXT NOT NULL,
      fallback INTEGER NOT NULL DEFAULT 0,
      used INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, device_id, key_id)
    );
    CREATE TABLE IF NOT EXISTS e2ee_identities (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      master_json TEXT NOT NULL,
      self_signing_json TEXT NOT NULL,
      user_signing_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS e2ee_signatures (
      signer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key_id TEXT NOT NULL,
      signatures_json TEXT NOT NULL,
      PRIMARY KEY (signer_id, user_id, key_id)
    );
    CREATE TABLE IF NOT EXISTS e2ee_waiting (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL,
      event_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS e2ee_waiting_device_idx ON e2ee_waiting(user_id, device_id, id);
    CREATE TABLE IF NOT EXISTS e2ee_chats (
      chat_key TEXT PRIMARY KEY,
      after_message_id INTEGER NOT NULL,
      started_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS e2ee_notes (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sealed_json TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS e2ee_backups (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      version TEXT NOT NULL,
      auth_json TEXT NOT NULL,
      locked_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS e2ee_backup_keys (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      version TEXT NOT NULL,
      room_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      sealed_json TEXT NOT NULL,
      PRIMARY KEY (user_id, version, room_id, session_id)
    );
  `);

  // `marks`: the numbers of the messages after which encryption was on, off, on and so on; none means that it was turned on
  // once and stayed so. `offs`: the sealed messages in which a person turned it off. Each device checks those itself.
  const columns = new Set(database.prepare("PRAGMA table_info(e2ee_chats)").all().map((column) => column.name));
  for (const name of ["marks_json", "offs_json"]) if (!columns.has(name)) database.exec(`ALTER TABLE e2ee_chats ADD COLUMN ${name} TEXT`);

  // One way only: once any chat is encrypted these routes keep working with the switch off.
  let running = enabled || Boolean(database.prepare("SELECT 1 FROM e2ee_chats LIMIT 1").get());
  /** Whether the app should load its crypto. "on" also lets new chats begin. */
  const state = () => enabled ? "on" : running ? "kept" : "off";
  const chatRow = database.prepare("SELECT after_message_id AS after, started_at AS since, marks_json AS marks, offs_json AS offs FROM e2ee_chats WHERE chat_key = ?");
  const turnsOf = (row) => ({ marks: parse(row.marks, [Number(row.after)]), offs: parse(row.offs, []), stored: row.marks ?? null });
  let groups = { groupOf: () => null, audience: (id) => [id] };
  const keyOf = (first, second) => groups.groupOf(second) ? second : groups.groupOf(first) ? first : [first, second].sort().join("|");
  /** The turns of a chat that is or was encrypted, or null. Any copy of the server may have changed them a moment ago, so they are read each time. */
  function sealedChat(first, second) {
    const row = running ? chatRow.get(keyOf(first, second)) : null;
    return row ? turnsOf(row) : null;
  }
  const isOn = (chat) => Boolean(chat) && chat.marks.length % 2 === 1;
  const isSealed = (first, second) => isOn(sealedChat(first, second));
  /** Sealed messages are taken in a chat that was ever encrypted: one may be under way while somebody turns it off. */
  const wasSealed = (first, second) => Boolean(sealedChat(first, second));

  const deviceRows = database.prepare("SELECT device_id AS id, keys_json AS keys FROM e2ee_devices WHERE user_id = ?");
  const identityRow = database.prepare("SELECT master_json AS master, self_signing_json AS selfSigning, user_signing_json AS userSigning FROM e2ee_identities WHERE user_id = ?");
  const enqueue = database.prepare("INSERT INTO e2ee_waiting (user_id, device_id, event_json, created_at) VALUES (?, ?, ?, ?)");

  let emit = () => undefined;
  let connectionsOf = () => [];
  /** Everyone who may need this person's keys: contacts, members of shared groups, and the person's own devices. */
  const circleOf = (userId) => new Set([
    userId, ...connectionsOf(userId),
    ...database.prepare("SELECT DISTINCT others.user_id AS id FROM group_members AS mine JOIN group_members AS others ON others.group_id = mine.group_id WHERE mine.user_id = ?").all(userId).map((row) => row.id),
  ]);
  const wake = (userIds) => { for (const id of new Set(userIds)) emit(id, "e2ee:sync", {}); };
  /** Tells every device in the circle to read this person's keys again. */
  function keysChanged(userId) {
    const circle = [...circleOf(userId)];
    const at = now();
    const event = JSON.stringify({ type: "inchat.keys_changed", user: matrixId(userId) });
    for (const id of circle) for (const device of deviceRows.all(id)) enqueue.run(id, device.id, event, at);
    wake(circle);
  }

  /** A device that was signed out: its keys and everything waiting for it go. */
  function forgetDevice(userId, deviceId) {
    if (!running) return;
    const gone = database.prepare("DELETE FROM e2ee_devices WHERE user_id = ? AND device_id = ?").run(userId, deviceId);
    database.prepare("DELETE FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ?").run(userId, deviceId);
    database.prepare("DELETE FROM e2ee_waiting WHERE user_id = ? AND device_id = ?").run(userId, deviceId);
    database.prepare("DELETE FROM e2ee_signatures WHERE user_id = ? AND key_id = ?").run(userId, deviceId);
    if (Number(gone.changes)) keysChanged(userId);
  }

  /** A mark that changes when a device or a member of the chat does (scheduled messages). */
  const peopleMark = (senderId, recipientId) => {
    const people = [...new Set([senderId, ...groups.audience(recipientId)])].sort();
    return JSON.stringify(people.map((id) => [id, deviceRows.all(id).map((row) => `${row.id}:${parse(row.keys)?.keys?.[`ed25519:${row.id}`] ?? ""}`).sort(), parse(identityRow.get(id)?.master)?.keys ?? null]));
  };

  /** What the chat list needs, as a plan for readRound (server/reads.mjs). */
  const boxQueries = () => running ? {
    sealedChats: [["SELECT chat_key AS chatKey, after_message_id AS after, started_at AS since, marks_json AS marks, offs_json AS offs FROM e2ee_chats", []]],
    enrolled: [["SELECT DISTINCT e2ee_identities.user_id AS id FROM e2ee_identities JOIN e2ee_devices ON e2ee_devices.user_id = e2ee_identities.user_id", []]],
  } : {};
  /** Adds to a chat whether it is encrypted, from where, and whether everyone in it could be written to that way. */
  const decorator = (viewerId, rows) => {
    if (!running) return (chat) => chat;
    const chats = new Map((rows.sealedChats ?? []).map((row) => [row.chatKey, row]));
    const enrolled = new Set((rows.enrolled ?? []).map((row) => row.id));
    return (chat) => {
      const row = chats.get(chat.group ? chat.id : [viewerId, chat.id].sort().join("|"));
      const people = chat.group ? chat.group.members.map((member) => member.id) : [viewerId, chat.id];
      const turns = row && turnsOf(row);
      const on = isOn(turns);
      return { ...chat, sealed: { on, after: row ? Number(row.after) : 0, ready: enabled && people.every((id) => enrolled.has(id)), ...(row && { off: !on, since: row.since, marks: turns.marks, offs: turns.offs }) } };
    };
  };

  function register({ app, emitTo, connections, chatGroups, canTalk, findMessage, emitUserChange, saveMessage, removeMedia = () => undefined }) {
    emit = emitTo;
    connectionsOf = connections;
    groups = chatGroups;

    app.use("/api/e2ee", (request, response, next) => {
      if (!running) return response.status(404).json({ error: "Encryption is off on this server." });
      if (!request.authenticatedLocalUserId || !request.deviceId) return response.status(401).json({ error: "Sign in to continue." });
      next();
    });
    const me = (request) => [request.authenticatedLocalUserId, request.deviceId];
    const bad = (response) => response.status(400).json({ error: "These keys could not be read.", code: "bad_keys" });

    const countKeys = (userId, deviceId) => Number(database.prepare("SELECT COUNT(*) AS count FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND fallback = 0").get(userId, deviceId).count);
    app.post("/api/e2ee/keys/upload", (request, response) => {
      const [userId, deviceId] = me(request);
      const { device_keys: deviceKeys, one_time_keys: oneTime, fallback_keys: fallback } = request.body;
      if (deviceKeys) {
        // A device speaks for itself only: its name is the sign-in's.
        if (deviceKeys.user_id !== matrixId(userId) || deviceKeys.device_id !== deviceId || !isObject(deviceKeys.keys) || !isObject(deviceKeys.signatures)) return bad(response);
        const before = parse(database.prepare("SELECT keys_json AS keys FROM e2ee_devices WHERE user_id = ? AND device_id = ?").get(userId, deviceId)?.keys);
        if (before && JSON.stringify(before.keys) !== JSON.stringify(deviceKeys.keys)) return response.status(409).json({ error: "This device already has other keys. Sign in again.", code: "device_taken" });
        database.prepare("INSERT INTO e2ee_devices (user_id, device_id, keys_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, device_id) DO UPDATE SET keys_json = excluded.keys_json")
          .run(userId, deviceId, JSON.stringify(deviceKeys), now());
        keysChanged(userId);
      }
      const add = database.prepare("INSERT OR IGNORE INTO e2ee_one_time_keys (user_id, device_id, key_id, key_json, fallback) VALUES (?, ?, ?, ?, ?)");
      if (isObject(oneTime) && countKeys(userId, deviceId) < mostOneTimeKeys) {
        for (const [keyId, key] of Object.entries(oneTime).slice(0, mostOneTimeKeys)) if (keyId.startsWith("signed_curve25519:")) add.run(userId, deviceId, keyId, JSON.stringify(key), 0);
      }
      const spare = isObject(fallback) ? Object.entries(fallback).find(([keyId]) => keyId.startsWith("signed_curve25519:")) : null;
      if (spare) {
        database.prepare("DELETE FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND fallback = 1").run(userId, deviceId);
        add.run(userId, deviceId, spare[0], JSON.stringify(spare[1]), 1);
      }
      response.json({ one_time_key_counts: { signed_curve25519: countKeys(userId, deviceId) } });
    });

    app.post("/api/e2ee/keys/query", (request, response) => {
      const [userId] = me(request);
      const circle = circleOf(userId);
      const asked = Object.keys(isObject(request.body.device_keys) ? request.body.device_keys : {}).slice(0, 200);
      const answer = { device_keys: {}, master_keys: {}, self_signing_keys: {}, user_signing_keys: {}, failures: {} };
      for (const id of asked) {
        const owner = accountId(id);
        if (!circle.has(owner)) continue;
        // What others have signed is shown only to the one who signed: who has checked whom is nobody else's business.
        const signed = new Map(database.prepare("SELECT key_id AS keyId, signatures_json AS signatures FROM e2ee_signatures WHERE user_id = ? AND signer_id IN (?, ?)").all(owner, owner, userId)
          .reduce((map, row) => map.set(row.keyId, [...(map.get(row.keyId) ?? []), parse(row.signatures, {})]), new Map()));
        const withSignatures = (key, keyId) => {
          const signatures = { ...key.signatures };
          for (const extra of signed.get(keyId) ?? []) for (const [signer, values] of Object.entries(extra)) signatures[signer] = { ...signatures[signer], ...values };
          return { ...key, signatures };
        };
        answer.device_keys[id] = Object.fromEntries(deviceRows.all(owner).map((row) => [row.id, withSignatures(parse(row.keys, {}), row.id)]));
        const identity = identityRow.get(owner);
        if (!identity) continue;
        const master = parse(identity.master);
        answer.master_keys[id] = withSignatures(master, Object.values(master.keys)[0]);
        answer.self_signing_keys[id] = parse(identity.selfSigning);
        if (owner === userId) answer.user_signing_keys[id] = parse(identity.userSigning);
      }
      response.json(answer);
    });

    app.post("/api/e2ee/keys/claim", (request, response) => {
      const [userId] = me(request);
      const circle = circleOf(userId);
      const answer = {};
      for (const [id, devices] of Object.entries(isObject(request.body.one_time_keys) ? request.body.one_time_keys : {}).slice(0, 200)) {
        const owner = accountId(id);
        if (!circle.has(owner)) continue;
        for (const deviceId of Object.keys(devices).slice(0, 50)) {
          let found = null;
          // Two servers may reach for the same key: the one whose delete counts has it.
          for (const row of database.prepare("SELECT key_id AS keyId, key_json AS key FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND fallback = 0 ORDER BY key_id LIMIT 5").all(owner, deviceId)) {
            if (Number(database.prepare("DELETE FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND key_id = ?").run(owner, deviceId, row.keyId).changes) === 1) { found = row; break; }
          }
          if (!found) {
            found = database.prepare("SELECT key_id AS keyId, key_json AS key FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND fallback = 1").get(owner, deviceId);
            if (found) database.prepare("UPDATE e2ee_one_time_keys SET used = 1 WHERE user_id = ? AND device_id = ? AND key_id = ?").run(owner, deviceId, found.keyId);
          }
          if (found) (answer[id] ??= {})[deviceId] = { [found.keyId]: parse(found.key) };
        }
      }
      response.json({ one_time_keys: answer, failures: {} });
    });

    app.post("/api/e2ee/identity", (request, response) => {
      const [userId] = me(request);
      const { master_key: master, self_signing_key: selfSigning, user_signing_key: userSigning } = request.body;
      const mine = (key, usage) => isObject(key) && key.user_id === matrixId(userId) && Array.isArray(key.usage) && key.usage[0] === usage && isObject(key.keys) && Object.keys(key.keys).length === 1;
      if (!mine(master, "master") || !mine(selfSigning, "self_signing") || !mine(userSigning, "user_signing")) return bad(response);
      const before = parse(identityRow.get(userId)?.master);
      const same = before && JSON.stringify(before.keys) === JSON.stringify(master.keys);
      if (before && !same && request.body.reset !== true) return response.status(409).json({ error: "This account already has its keys. Approve this device from another one.", code: "identity_exists" });
      if (before && !same) {
        // A new identity starts over: what the old one signed and saved is of no use to it.
        database.prepare("DELETE FROM e2ee_signatures WHERE user_id = ? OR signer_id = ?").run(userId, userId);
        database.prepare("DELETE FROM e2ee_backups WHERE user_id = ?").run(userId);
        database.prepare("DELETE FROM e2ee_backup_keys WHERE user_id = ?").run(userId);
      }
      database.prepare(`INSERT INTO e2ee_identities (user_id, master_json, self_signing_json, user_signing_json, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET master_json = excluded.master_json, self_signing_json = excluded.self_signing_json, user_signing_json = excluded.user_signing_json, created_at = excluded.created_at`)
        .run(userId, JSON.stringify(master), JSON.stringify(selfSigning), JSON.stringify(userSigning), now());
      keysChanged(userId);
      response.json({});
    });

    app.post("/api/e2ee/signatures", (request, response) => {
      const [userId] = me(request);
      const circle = circleOf(userId);
      const changed = new Set();
      for (const [id, keys] of Object.entries(isObject(request.body) ? request.body : {}).slice(0, 50)) {
        const owner = accountId(id);
        if (!circle.has(owner) || !isObject(keys)) continue;
        for (const [keyId, key] of Object.entries(keys).slice(0, 50)) {
          const signatures = key?.signatures?.[matrixId(userId)];
          if (!isObject(signatures)) continue;
          const before = parse(database.prepare("SELECT signatures_json AS json FROM e2ee_signatures WHERE signer_id = ? AND user_id = ? AND key_id = ?").get(userId, owner, keyId)?.json, {});
          database.prepare("INSERT INTO e2ee_signatures (signer_id, user_id, key_id, signatures_json) VALUES (?, ?, ?, ?) ON CONFLICT(signer_id, user_id, key_id) DO UPDATE SET signatures_json = excluded.signatures_json")
            .run(userId, owner, keyId, JSON.stringify({ [matrixId(userId)]: { ...before[matrixId(userId)], ...signatures } }));
          changed.add(owner);
        }
      }
      for (const owner of changed) if (owner === userId) keysChanged(userId);
      // Having checked a contact is told to one's own devices only.
      if ([...changed].some((owner) => owner !== userId)) {
        for (const owner of changed) for (const device of deviceRows.all(userId)) enqueue.run(userId, device.id, JSON.stringify({ type: "inchat.keys_changed", user: matrixId(owner) }), now());
        wake([userId]);
      }
      response.json({ failures: {} });
    });

    app.post("/api/e2ee/to-device", (request, response) => {
      const [userId, deviceId] = me(request);
      const { type, messages } = request.body;
      // Sealed messages, requests for a missing key (they hold no key), notes that a key is withheld, and the steps of approving a device.
      if (typeof type !== "string" || !/^m\.(room\.encrypted|room_key_request|room_key\.withheld|secret\.request|key\.verification\.[a-z_]+)$/.test(type) || !isObject(messages)) return bad(response);
      const circle = circleOf(userId);
      const at = now();
      const told = new Set();
      for (const [id, devices] of Object.entries(messages).slice(0, 200)) {
        const owner = accountId(id);
        if (!circle.has(owner) || !isObject(devices)) continue;
        const present = deviceRows.all(owner).map((row) => row.id);
        for (const [target, content] of Object.entries(devices).slice(0, 100)) {
          for (const device of target === "*" ? present.filter((item) => owner !== userId || item !== deviceId) : present.filter((item) => item === target)) {
            enqueue.run(owner, device, JSON.stringify({ type, sender: matrixId(userId), content }), at);
            told.add(owner);
          }
        }
      }
      wake(told);
      response.json({});
    });

    /** Everything waiting for this device. What the last answer brought is named in `ack` once it is safely kept, and only then goes. */
    app.post("/api/e2ee/sync", (request, response) => {
      const [userId, deviceId] = me(request);
      const ack = Array.isArray(request.body.ack) ? request.body.ack.filter(Number.isSafeInteger).slice(0, 500) : [];
      if (ack.length) database.prepare(`DELETE FROM e2ee_waiting WHERE user_id = ? AND device_id = ? AND id IN (${ack.map(() => "?").join(", ")})`).run(userId, deviceId, ...ack);
      const rows = database.prepare("SELECT id, event_json AS event FROM e2ee_waiting WHERE user_id = ? AND device_id = ? ORDER BY id LIMIT ?").all(userId, deviceId, pageOfEvents + 1);
      const spare = database.prepare("SELECT used FROM e2ee_one_time_keys WHERE user_id = ? AND device_id = ? AND fallback = 1").get(userId, deviceId);
      response.json({
        events: rows.slice(0, pageOfEvents).map((row) => ({ id: Number(row.id), event: parse(row.event, {}) })),
        more: rows.length > pageOfEvents,
        counts: { signed_curve25519: countKeys(userId, deviceId) },
        unusedFallback: spare && !Number(spare.used) ? ["signed_curve25519"] : [],
        identity: Boolean(identityRow.get(userId)),
        uploaded: Boolean(database.prepare("SELECT 1 FROM e2ee_devices WHERE user_id = ? AND device_id = ?").get(userId, deviceId)),
        backup: Boolean(database.prepare("SELECT 1 FROM e2ee_backups WHERE user_id = ?").get(userId)),
        state: state(),
      });
    });

    const newest = (userId, chatId) => Number((groups.groupOf(chatId)
      ? database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE recipient_id = ?").get(chatId)
      : database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)").get(userId, chatId, chatId, userId)).id);
    /** Whether this person may turn the encryption of this chat on and off: either of two people, and in a group its owner. */
    const refuses = (userId, chatId, response) => {
      const group = groups.groupOf(chatId);
      if (!group || group.ownerId === userId) return false;
      response.status(403).json({ error: "Only the owner of the group can change it." });
      return true;
    };
    /** Writes the next turn, unless somebody else was quicker. */
    const turned = (userId, chatId, before, marks, offs) => Number(database.prepare("UPDATE e2ee_chats SET marks_json = ?, offs_json = ? WHERE chat_key = ? AND COALESCE(marks_json, '') = ?")
      .run(JSON.stringify(marks), JSON.stringify(offs), keyOf(userId, chatId), before.stored ?? "").changes) === 1;
    const chatFor = (request, response) => {
      const [userId] = me(request);
      const chatId = typeof request.body.chatId === "string" ? request.body.chatId : "";
      if (chatId && chatId !== userId && canTalk(userId, chatId)) return { userId, chatId };
      return void response.status(403).json({ error: "This conversation is not available." });
    };
    const quicker = { error: "Somebody else has just changed this. Try again.", code: "changed" };

    /** From here on the chat is encrypted. After somebody turned it off, only a person who asks for it (`again`) turns it on. */
    app.post("/api/e2ee/chats", (request, response) => {
      const chat = chatFor(request, response);
      if (!chat) return;
      const { userId, chatId } = chat;
      const people = [...new Set([userId, ...groups.audience(chatId)])];
      const before = sealedChat(userId, chatId);
      if (!isOn(before)) {
        if (before && request.body.again !== true) return response.status(409).json({ error: "Encryption was turned off in this chat.", code: "turned_off" });
        if (before && refuses(userId, chatId, response)) return;
        if (!enabled) return response.status(409).json({ error: "Encryption is off on this server.", code: "off" });
        if (!people.every((id) => identityRow.get(id) && deviceRows.all(id).length)) return response.status(409).json({ error: "Someone in this chat needs to update INChat first.", code: "not_ready" });
        if (!before) database.prepare("INSERT OR IGNORE INTO e2ee_chats (chat_key, after_message_id, started_at) VALUES (?, ?, ?)").run(keyOf(userId, chatId), newest(userId, chatId), now());
        else if (!turned(userId, chatId, before, [...before.marks, Math.max(newest(userId, chatId), before.marks.at(-1))], before.offs)) return response.status(409).json(quicker);
        running = true;
        emitUserChange(people, "message");
      }
      const { marks, offs } = sealedChat(userId, chatId);
      response.json({ after: marks[0], marks, offs });
    });
    /** Turns it off with a sealed message that says so: the others' devices believe that message, not the server. */
    app.post("/api/e2ee/chats/off", (request, response) => {
      const chat = chatFor(request, response);
      if (!chat || refuses(chat.userId, chat.chatId, response)) return;
      const { userId, chatId } = chat;
      const sealed = sealedEvent(request.body.sealed);
      const clientId = typeof request.body.clientId === "string" && /^[\w-]{8,60}$/.test(request.body.clientId) ? request.body.clientId : null;
      if (!sealed || !clientId) return response.status(400).json(updateApp);
      const before = sealedChat(userId, chatId);
      if (!isOn(before)) return response.status(409).json(quicker);
      const { id, createdAt } = saveMessage({ senderId: userId, recipientId: chatId, kind: "encrypted", body: "", payload: { sealed }, clientId });
      const marks = [...before.marks, id];
      if (!turned(userId, chatId, before, marks, [...before.offs, { id, by: userId, sealed, createdAt }])) {
        database.prepare("DELETE FROM messages WHERE id = ?").run(id);
        return response.status(409).json(quicker);
      }
      emitUserChange([...new Set([userId, ...groups.audience(chatId)])], "message");
      response.status(201).json({ id, createdAt, marks });
    });

    /** Puts another sealed text in the place of the sender's own: an edit, or a live place that has moved. */
    app.put("/api/messages/:messageId/sealed", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const sealed = sealedEvent(request.body.sealed);
      if (!sealed) return response.status(400).json(updateApp);
      if (message.kind !== "encrypted" || message.senderId !== message.userId) return response.status(403).json({ error: "Only your own messages can be edited." });
      const payload = parse(message.payloadJson, {});
      database.prepare("UPDATE messages SET metadata_json = ? WHERE id = ?").run(JSON.stringify({ ...payload, sealed }), message.id);
      emitUserChange([message.senderId, message.recipientId], "message-updated", { messageId: message.id });
      response.json({ edited: true });
    });
    /** One sealed note for each person and message: reaction, vote, answer or pin. The server is not told which. */
    app.put("/api/messages/:messageId/note", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const sealed = sealedEvent(request.body.sealed);
      if (!sealed || !wasSealed(message.senderId, message.recipientId)) return response.status(400).json(updateApp);
      database.prepare("INSERT INTO e2ee_notes (message_id, user_id, sealed_json) VALUES (?, ?, ?) ON CONFLICT(message_id, user_id) DO UPDATE SET sealed_json = excluded.sealed_json")
        .run(message.id, message.userId, JSON.stringify(sealed));
      emitUserChange([message.senderId, message.recipientId], "message-updated", { messageId: message.id });
      response.json({ saved: true });
    });

    /** A view-once photo was opened: when everyone it was for has done so, its file goes. */
    app.post("/api/messages/:messageId/opened", (request, response) => {
      const message = findMessage(request, response);
      if (!message) return;
      const mediaIds = parse(message.payloadJson, {}).mediaIds ?? [];
      if (message.kind !== "encrypted" || message.senderId === message.userId || !mediaIds.length) return response.status(400).json({ error: "There is nothing to open here." });
      database.prepare("INSERT OR IGNORE INTO once_views (message_id, user_id, media_id, pass, opened_at) VALUES (?, ?, ?, ?, ?)").run(message.id, message.userId, mediaIds[0], "sealed", now());
      const seen = new Set(database.prepare("SELECT user_id AS id FROM once_views WHERE message_id = ?").all(message.id).map((row) => row.id));
      if (groups.audience(message.recipientId).filter((id) => id !== message.senderId).every((id) => seen.has(id))) for (const id of mediaIds) removeMedia(id, message.senderId);
      response.json({ opened: true });
    });

    // ---------- Key backup. Both parts are sealed on the device; only the recovery key opens them. ----------
    app.get("/api/e2ee/backup", (request, response) => {
      const [userId] = me(request);
      const row = database.prepare("SELECT version, auth_json AS auth, locked_json AS locked FROM e2ee_backups WHERE user_id = ?").get(userId);
      response.json({ backup: row ? { version: row.version, auth: parse(row.auth), locked: parse(row.locked) } : null });
    });
    app.put("/api/e2ee/backup", (request, response) => {
      const [userId] = me(request);
      const { version, auth, locked } = request.body;
      const base64 = (value, most) => typeof value === "string" && value.length <= most && /^[A-Za-z0-9+/=]+$/.test(value);
      if (!/^[\w-]{8,64}$/.test(version ?? "") || !base64(auth?.public_key, 100) || !base64(locked?.iv, 40) || !base64(locked?.salt, 100) || !base64(locked?.data, 4000)) return bad(response);
      const kept = { public_key: auth.public_key, ...(isObject(auth.signatures) ? { signatures: auth.signatures } : {}) };
      database.prepare(`INSERT INTO e2ee_backups (user_id, version, auth_json, locked_json, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET version = excluded.version, auth_json = excluded.auth_json, locked_json = excluded.locked_json, created_at = excluded.created_at`)
        .run(userId, version, JSON.stringify(kept), JSON.stringify({ iv: locked.iv, salt: locked.salt, data: locked.data }), now());
      database.prepare("DELETE FROM e2ee_backup_keys WHERE user_id = ? AND version != ?").run(userId, version);
      wake([userId]);
      response.json({ version });
    });
    app.put("/api/e2ee/backup/keys", (request, response) => {
      const [userId] = me(request);
      const version = String(request.query.version ?? "");
      if (!database.prepare("SELECT 1 FROM e2ee_backups WHERE user_id = ? AND version = ?").get(userId, version) || !isObject(request.body.rooms)) return response.status(409).json({ error: "This backup has been replaced.", code: "backup_replaced" });
      const save = database.prepare("INSERT INTO e2ee_backup_keys (user_id, version, room_id, session_id, sealed_json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, version, room_id, session_id) DO UPDATE SET sealed_json = excluded.sealed_json");
      const before = database.prepare("SELECT sealed_json AS json FROM e2ee_backup_keys WHERE user_id = ? AND version = ? AND room_id = ? AND session_id = ?");
      for (const [roomId, room] of Object.entries(request.body.rooms)) for (const [sessionId, session] of Object.entries(room?.sessions ?? {})) {
        // A key that reaches further back is not replaced by one that does not.
        const old = parse(before.get(userId, version, roomId, sessionId)?.json);
        if (old && old.first_message_index <= session.first_message_index) continue;
        save.run(userId, version, roomId, sessionId, JSON.stringify(session));
      }
      const count = Number(database.prepare("SELECT COUNT(*) AS count FROM e2ee_backup_keys WHERE user_id = ? AND version = ?").get(userId, version).count);
      response.json({ etag: String(count), count });
    });
    app.get("/api/e2ee/backup/keys", (request, response) => {
      const [userId] = me(request);
      const after = String(request.query.after ?? "");
      const rows = database.prepare("SELECT room_id AS roomId, session_id AS sessionId, sealed_json AS sealed FROM e2ee_backup_keys WHERE user_id = ? AND version = ? AND session_id > ? ORDER BY session_id LIMIT 500").all(userId, String(request.query.version ?? ""), after);
      response.json({ keys: rows.map((row) => ({ roomId: row.roomId, sessionId: row.sessionId, session: parse(row.sealed) })), next: rows.length === 500 ? rows.at(-1).sessionId : null });
    });
  }

  /** Waiting messages for devices that have not come for them in a long time. */
  const tidy = () => { if (running) database.prepare("DELETE FROM e2ee_waiting WHERE created_at < ?").run(new Date(Date.now() - keepWaitingMs).toISOString()); };

  return { register, state, sealedChat, isSealed, wasSealed, forgetDevice, peopleMark, boxQueries, decorator, tidy, updateApp, enabled };
}
