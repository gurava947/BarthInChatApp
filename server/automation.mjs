// Chat automation: an away message that answers for a person while they are not around. It lives on the server, so it
// replies when no INChat page is open. Each person who writes gets one reply per 24 hours, and a reply never starts
// another one, because replies are saved here and do not pass through the route that sends messages.
const day = 86_400_000;
const modes = ["always", "daily", "period"];
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
export const messageLimit = 300;

const now = () => new Date().toISOString();
const toMinutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));

/** The time of day in a zone as minutes after midnight, or null when the zone is not one. */
export function minutesIn(zone, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
    const part = (type) => Number(parts.find((item) => item.type === type)?.value);
    return part("hour") * 60 + part("minute");
  } catch {
    return null;
  }
}

/** True when the schedule says the away message is due at this moment. */
export function isDue(config, at = new Date()) {
  if (!config?.enabled || !config.message) return false;
  if (config.mode === "always") return true;
  if (config.mode === "period") return Date.parse(config.startsAt) <= at.getTime() && at.getTime() < Date.parse(config.endsAt);
  const minutes = minutesIn(config.zone || "UTC", at);
  if (minutes === null || !clock.test(config.from) || !clock.test(config.to)) return false;
  const from = toMinutes(config.from);
  const to = toMinutes(config.to);
  // A window that ends before it starts runs through midnight.
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

export function createAutomation({ database, isGroup }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_automation (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'always',
      from_time TEXT NOT NULL DEFAULT '',
      to_time TEXT NOT NULL DEFAULT '',
      zone TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL DEFAULT '',
      ends_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS automation_sent (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (user_id, peer_id)
    );
  `);
  const configRow = database.prepare("SELECT enabled, message, mode, from_time AS \"from\", to_time AS \"to\", zone, starts_at AS startsAt, ends_at AS endsAt FROM chat_automation WHERE user_id = ?");
  /** Every private message asks for the recipient's config; a statement costs a round trip on the AWS server, so an answer is kept for 10 seconds and dropped when the person saves a change. */
  const kept = new Map();
  const configOf = (userId) => {
    const hit = kept.get(userId);
    if (hit && Date.now() - hit.at < 10_000) return hit.config;
    const row = configRow.get(userId);
    const config = row ? { ...row, enabled: Boolean(row.enabled) } : null;
    kept.set(userId, { at: Date.now(), config });
    return config;
  };
  const view = (userId) => {
    const config = configOf(userId) ?? { enabled: false, message: "", mode: "always", from: "", to: "", zone: "", startsAt: "", endsAt: "" };
    return { ...config, due: isDue(config), limit: messageLimit };
  };
  let emit = () => undefined;
  let push = () => undefined;

  /**
   * Called after `senderId` has written to `recipientId`. When the recipient's away message is due and the sender has not
   * had it in the last 24 hours, it is saved as a message from the recipient. Returns the new message id, or 0.
   */
  function reply(senderId, recipientId) {
    if (senderId === recipientId || isGroup(senderId) || isGroup(recipientId)) return 0;
    const config = configOf(recipientId);
    if (!config || !isDue(config)) return 0;
    if (database.prepare("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?").get(recipientId, senderId)) return 0;
    const last = database.prepare("SELECT sent_at AS sentAt FROM automation_sent WHERE user_id = ? AND peer_id = ?").get(recipientId, senderId);
    if (last && Date.now() - Date.parse(last.sentAt) < day) return 0;
    const at = now();
    database.prepare("INSERT INTO automation_sent (user_id, peer_id, sent_at) VALUES (?, ?, ?) ON CONFLICT(user_id, peer_id) DO UPDATE SET sent_at = excluded.sent_at").run(recipientId, senderId, at);
    // The person who wrote has not read this reply yet, so it starts as unread for them.
    const previous = database.prepare(`
      SELECT COALESCE(MAX(id), 0) AS id FROM messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
    `).get(senderId, recipientId, recipientId, senderId).id;
    database.prepare("INSERT OR IGNORE INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)").run(senderId, recipientId, previous, at);
    const id = Number(database.prepare("INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json) VALUES (?, ?, ?, ?, 'text', NULL)")
      .run(recipientId, senderId, config.message, at).lastInsertRowid);
    database.prepare("INSERT INTO message_meta (message_id, auto_at) VALUES (?, ?) ON CONFLICT(message_id) DO UPDATE SET auto_at = excluded.auto_at").run(id, at);
    emit([recipientId, senderId], "message", { messageId: id, senderId: recipientId, recipientId: senderId, body: config.message, kind: "text", createdAt: at });
    push({ id, senderId: recipientId, recipientId: senderId, kind: "text", body: config.message, payload: {} });
    return id;
  }
  /** The route that sends messages has already saved the message, so a failure here is logged and never reaches the sender. */
  const answer = (senderId, recipientId) => {
    try { return reply(senderId, recipientId); } catch (error) { console.error("The away message could not be sent.", error); return 0; }
  };

  function register({ app, authEnabled, emitUserChange }) {
    emit = emitUserChange;
    push = (message) => app.locals.pushMessage?.(message);
    // The forward route lives in features.mjs and reaches the away message through here.
    app.locals.automationAnswer = answer;
    const actor = (request) => request.authenticatedLocalUserId ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");
    const known = (request, response) => {
      const userId = actor(request);
      if (userId && database.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) return userId;
      response.status(400).json({ error: "A valid account is required." });
      return "";
    };

    app.get("/api/automation", (request, response) => {
      const userId = known(request, response);
      if (userId) response.json(view(userId));
    });
    app.put("/api/automation", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const before = view(userId);
      const body = request.body ?? {};
      const bad = (error, field) => response.status(400).json({ error, field });
      const enabled = typeof body.enabled === "boolean" ? body.enabled : before.enabled;
      const message = typeof body.message === "string" ? body.message.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").trim() : before.message;
      if (message.length > messageLimit) return bad(`Keep the message under ${messageLimit} characters.`, "message");
      if (enabled && !message) return bad("Write the message first.", "message");
      const mode = typeof body.mode === "string" ? body.mode : before.mode;
      if (!modes.includes(mode)) return bad("Choose when the message is sent.", "mode");
      const next = { enabled, message, mode, from: before.from, to: before.to, zone: before.zone, startsAt: before.startsAt, endsAt: before.endsAt };
      if (mode === "daily") {
        next.from = typeof body.from === "string" ? body.from : before.from;
        next.to = typeof body.to === "string" ? body.to : before.to;
        next.zone = typeof body.zone === "string" ? body.zone.slice(0, 64) : before.zone;
        if (!clock.test(next.from) || !clock.test(next.to)) return bad("Choose the hours as 24-hour times, like 22:00.", "from");
        if (next.from === next.to) return bad("Start and end must be different times.", "to");
        if (minutesIn(next.zone || "UTC") === null) return bad("This time zone is not known.", "zone");
      }
      if (mode === "period") {
        const start = Date.parse(typeof body.startsAt === "string" ? body.startsAt : before.startsAt);
        const end = Date.parse(typeof body.endsAt === "string" ? body.endsAt : before.endsAt);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return bad("Choose the day and time it starts and ends.", "startsAt");
        if (end <= start) return bad("It must end after it starts.", "endsAt");
        next.startsAt = new Date(start).toISOString();
        next.endsAt = new Date(end).toISOString();
      }
      database.prepare(`
        INSERT INTO chat_automation (user_id, enabled, message, mode, from_time, to_time, zone, starts_at, ends_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, message = excluded.message, mode = excluded.mode, from_time = excluded.from_time, to_time = excluded.to_time,
          zone = excluded.zone, starts_at = excluded.starts_at, ends_at = excluded.ends_at, updated_at = excluded.updated_at
      `).run(userId, Number(next.enabled), next.message, next.mode, next.from, next.to, next.zone, next.startsAt, next.endsAt, now());
      kept.delete(userId);
      // A new message or a new schedule starts over: people who were answered before may be answered again.
      if (next.message !== before.message || next.mode !== before.mode || next.enabled !== before.enabled) database.prepare("DELETE FROM automation_sent WHERE user_id = ?").run(userId);
      response.json(view(userId));
    });
  }

  return { register, answer };
}
