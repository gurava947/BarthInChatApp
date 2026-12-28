// Messages that wait on the server until their time and are then sent like any other, whether or not a page is open.
// What wakes the server: a timer where it keeps running; on Vercel a delayed message of Vercel Queues (api/scheduled-send.mjs),
// and, should that fail, every page that checks in. Whoever comes first claims a message, so it goes out once.
import { randomUUID } from "node:crypto";

export const scheduleTopic = "scheduled-messages";
/** A queue keeps a message for seven days at most; a longer wait goes on in steps. */
const longestDelay = 6 * 86_400;
const mostWaiting = 100;
const furthest = 366 * 86_400_000;
/** A server that stopped halfway leaves its claim behind: after this long another one takes over. */
const claimMs = 120_000;

const now = () => new Date().toISOString();

const vercelQueue = (routing) => import("@vercel/queue").then(({ Queue }) => new Queue({ routing }));
/** Asks Vercel Queues to call api/scheduled-send.mjs at that time. */
export async function wakeAt(sendAt, makeQueue = process.env.VERCEL ? vercelQueue : null) {
  if (!makeQueue) return;
  const wait = Math.min(longestDelay, Math.max(0, Math.ceil((Date.parse(sendAt) - Date.now()) / 1000)));
  const ask = async (routing) => (await makeQueue(routing)).send(scheduleTopic, { sendAt }, { delaySeconds: wait, retentionSeconds: 7 * 86_400 });
  // "follow" calls the newest version of this branch. Vercel has not opened it to every project; "pin" calls the version that
  // asked, which reads the same database and so sends the same messages.
  try { await ask("follow"); } catch { await ask("pin"); }
}

export function createScheduled({ database, isValidUser, isGroup, isConnected, emitUserChange, deliver, wake = wakeAt, isSealed = () => false, peopleMark = () => "", sealedEvent = () => null }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS scheduled_messages (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      send_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      claimed_at TEXT,
      failed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS scheduled_messages_send_at_idx ON scheduled_messages(send_at);
  `);
  // For encrypted chats: the sealed message, and who could read it when it was sealed (server/e2ee.mjs). `stale`: that has changed.
  const present = new Set(database.prepare("PRAGMA table_info(scheduled_messages)").all().map((column) => column.name));
  for (const [name, type] of [["sealed_json", "TEXT"], ["people_mark", "TEXT"], ["client_id", "TEXT"], ["stale", "INTEGER NOT NULL DEFAULT 0"]]) {
    if (!present.has(name)) database.exec(`ALTER TABLE scheduled_messages ADD COLUMN ${name} ${type}`);
  }
  const columns = "id, sender_id AS senderId, recipient_id AS recipientId, body, send_at AS sendAt, failed_at AS failedAt, sealed_json AS sealedJson, people_mark AS peopleMark, client_id AS clientId, stale";
  const mine = (userId) => database.prepare(`SELECT ${columns} FROM scheduled_messages WHERE sender_id = ? ORDER BY send_at, id`).all(userId)
    .map(({ id, recipientId, body, sendAt, failedAt, sealedJson, stale }) => ({ id, chatId: recipientId, text: body, sendAt, failed: Boolean(failedAt), ...(sealedJson ? { sealed: JSON.parse(sealedJson) } : {}), ...(Number(stale) ? { again: true } : {}) }));

  function send(row) {
    const stale = new Date(Date.now() - claimMs).toISOString();
    const claimed = database.prepare("UPDATE scheduled_messages SET claimed_at = ? WHERE id = ? AND (claimed_at IS NULL OR claimed_at < ?)").run(now(), row.id, stale);
    if (Number(claimed.changes) !== 1) return false;
    if (!isConnected(row.senderId, row.recipientId)) {
      database.prepare("UPDATE scheduled_messages SET failed_at = ?, claimed_at = NULL WHERE id = ?").run(now(), row.id);
      emitUserChange([row.senderId], "scheduled");
      return false;
    }
    // Someone has a new device, or the group has changed: whoever came cannot read it, whoever left could. The sender seals it again.
    // The same goes for a plain text that was waiting when its chat became encrypted.
    if (row.sealedJson ? peopleMark(row.senderId, row.recipientId) !== row.peopleMark : isSealed(row.senderId, row.recipientId)) {
      database.prepare("UPDATE scheduled_messages SET failed_at = ?, claimed_at = NULL, stale = 1 WHERE id = ?").run(now(), row.id);
      emitUserChange([row.senderId], "scheduled");
      return false;
    }
    try {
      // The message carries the id it waited under, so a second try after a crash finds the first one.
      if (row.sealedJson) deliver({ senderId: row.senderId, recipientId: row.recipientId, kind: "encrypted", body: "", payload: { sealed: JSON.parse(row.sealedJson) }, clientId: row.clientId });
      else deliver({ senderId: row.senderId, recipientId: row.recipientId, body: row.body, clientId: `scheduled-${row.id}` });
      database.prepare("DELETE FROM scheduled_messages WHERE id = ?").run(row.id);
    } catch (error) {
      database.prepare("UPDATE scheduled_messages SET claimed_at = NULL WHERE id = ?").run(row.id);
      throw error;
    }
    emitUserChange([row.senderId], "scheduled");
    return true;
  }
  /** Sends everything whose time has come. One that fails does not hold up the others; the error comes at the end, so that the caller tries again. */
  function runDue() {
    const stale = new Date(Date.now() - claimMs).toISOString();
    const due = database.prepare(`SELECT ${columns} FROM scheduled_messages WHERE send_at <= ? AND failed_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?) ORDER BY send_at, id LIMIT 100`)
      .all(now(), stale);
    let failure;
    for (const row of due) try { send(row); } catch (error) { failure = error; }
    if (failure) throw failure;
  }

  function register({ app, authEnabled }) {
    const actor = (request) => request.authenticatedLocalUserId ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");
    const known = (request, response) => {
      const userId = actor(request);
      if (isValidUser(userId)) return userId;
      response.status(400).json({ error: "A valid account is required." });
      return "";
    };
    /** The time that was asked for as an ISO text, or null after the answer has said what is wrong. */
    const timeFrom = (value, response) => {
      const at = typeof value === "string" ? Date.parse(value) : NaN;
      if (at > Date.now() && at < Date.now() + furthest) return new Date(at).toISOString();
      response.status(400).json({ error: "Choose a time that is still to come, within a year.", field: "sendAt" });
      return null;
    };
    const wakeSoon = (sendAt) => wake(sendAt).catch((error) => console.error("No wake-up call for a scheduled message; pages that check in send it.", error));
    const own = (request, response, userId) => {
      const row = database.prepare(`SELECT ${columns} FROM scheduled_messages WHERE id = ? AND sender_id = ?`).get(request.params.id, userId);
      if (!row) response.status(404).json({ error: "This message has already been sent or deleted." });
      return row;
    };

    app.get("/api/scheduled", (request, response) => {
      const userId = known(request, response);
      if (userId) response.json({ items: mine(userId) });
    });
    app.post("/api/scheduled", async (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const { recipientId } = request.body;
      const body = typeof request.body.body === "string" ? request.body.body.trim() : "";
      if (!isValidUser(recipientId) || recipientId === userId || isGroup(userId)) return response.status(400).json({ error: "Choose a chat for this message." });
      if (!isConnected(userId, recipientId)) return response.status(403).json({ error: "Accept this account's connection request before messaging." });
      const sealed = sealedEvent(request.body.sealed);
      const clientId = typeof request.body.clientId === "string" && /^[\w-]{8,60}$/.test(request.body.clientId) ? request.body.clientId : "";
      if (isSealed(userId, recipientId) && (!sealed || !clientId || body)) return response.status(409).json({ error: "Update INChat to write in this chat.", code: "update_app" });
      if (sealed && !isSealed(userId, recipientId)) return response.status(409).json({ error: "This chat is not encrypted yet.", code: "not_sealed" });
      if (!sealed && (!body || body.length > 2000)) return response.status(400).json({ error: "Text messages must contain 1–2,000 characters." });
      const sendAt = timeFrom(request.body.sendAt, response);
      if (!sendAt) return;
      if (Number(database.prepare("SELECT COUNT(*) AS count FROM scheduled_messages WHERE sender_id = ?").get(userId).count) >= mostWaiting) {
        return response.status(400).json({ error: `Up to ${mostWaiting} messages can wait at once.` });
      }
      const id = randomUUID();
      database.prepare("INSERT INTO scheduled_messages (id, sender_id, recipient_id, body, send_at, created_at, sealed_json, people_mark, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, userId, recipientId, body, sendAt, now(), sealed ? JSON.stringify(sealed) : null, sealed ? peopleMark(userId, recipientId) : null, sealed ? clientId : null);
      await wakeSoon(sendAt);
      emitUserChange([userId], "scheduled");
      response.status(201).json({ id, items: mine(userId) });
    });
    app.patch("/api/scheduled/:id", async (request, response) => {
      const userId = known(request, response);
      const row = userId && own(request, response, userId);
      if (!row) return;
      const sendAt = timeFrom(request.body.sendAt, response);
      if (!sendAt) return;
      const { changes } = database.prepare("UPDATE scheduled_messages SET send_at = ?, failed_at = NULL, stale = 0 WHERE id = ? AND claimed_at IS NULL").run(sendAt, row.id);
      if (!Number(changes)) return response.status(409).json({ error: "This message is being sent now." });
      await wakeSoon(sendAt);
      emitUserChange([userId], "scheduled");
      response.json({ items: mine(userId) });
    });
    app.post("/api/scheduled/:id/send", (request, response) => {
      const userId = known(request, response);
      const row = userId && own(request, response, userId);
      if (!row) return;
      if (!send(row)) return response.status(409).json({ error: "This message could not be sent now." });
      response.json({ items: mine(userId) });
    });
    app.delete("/api/scheduled/:id", (request, response) => {
      const userId = known(request, response);
      const row = userId && own(request, response, userId);
      if (!row) return;
      const { changes } = database.prepare("DELETE FROM scheduled_messages WHERE id = ? AND claimed_at IS NULL").run(row.id);
      if (!Number(changes)) return response.status(409).json({ error: "This message is being sent now." });
      emitUserChange([userId], "scheduled");
      response.json({ items: mine(userId) });
    });
  }
  return { register, runDue };
}
