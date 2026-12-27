// View-once photos: each person the photo was sent to can open it one time. The chat never holds its address; opening it
// gives a pass that works for that person for a minute. When everyone has opened it, the file is deleted.
import { randomUUID } from "node:crypto";

const passMs = 60_000;

export function createOnce({ database, isConnected, audience, emitUserChange }) {
  if (!database.prepare("PRAGMA table_info(media_files)").all().some((column) => column.name === "view_once")) {
    database.exec("ALTER TABLE media_files ADD COLUMN view_once INTEGER NOT NULL DEFAULT 0");
  }
  database.exec(`
    CREATE TABLE IF NOT EXISTS once_views (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_id TEXT NOT NULL,
      pass TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS once_views_media_idx ON once_views(media_id);
  `);
  const parse = (json) => { try { return JSON.parse(json ?? "{}") ?? {}; } catch { return {}; } };

  /** view_once: 1 waits for its looks, 2 has had the last one. */
  const mark = (mediaId) => database.prepare("UPDATE media_files SET view_once = 1 WHERE id = ?").run(mediaId);
  /** What a chat shows of such a photo: never the file, only whether it was opened. */
  const view = (payload, authorIsViewer, viewerId) => {
    const openedBy = Array.isArray(payload.openedBy) ? payload.openedBy : [];
    return { kind: "media", files: [], once: { opened: authorIsViewer ? openedBy.length > 0 : openedBy.includes(viewerId) } };
  };
  /** Whether this pass opens this file for this person, right now. */
  const allows = (mediaId, userId, pass) => typeof pass === "string" && Boolean(database.prepare("SELECT 1 FROM once_views WHERE media_id = ? AND user_id = ? AND pass = ? AND opened_at > ?")
    .get(mediaId, userId, pass, new Date(Date.now() - passMs).toISOString()));
  /** The Android app shows the photo on a screen of its own that no screenshot can be taken of (android/, OnceActivity). It has
      no sign-in, so the pass alone lets it fetch this one file, for as long as the pass lasts. */
  const passShape = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const opensWithPass = (request) => {
    const mediaId = request.method === "GET" && /^\/media\/([\w-]{1,100})$/.exec(request.path)?.[1];
    const { userId, once: pass } = request.query;
    return Boolean(mediaId) && typeof userId === "string" && typeof pass === "string" && passShape.test(pass) && allows(mediaId, userId, pass);
  };
  /** Files that everyone has seen, a little after the last pass has run out. */
  const finished = () => database.prepare(`
    SELECT id, owner_id AS ownerId FROM media_files WHERE view_once = 2
      AND NOT EXISTS (SELECT 1 FROM once_views WHERE once_views.media_id = media_files.id AND once_views.opened_at > ?)
  `).all(new Date(Date.now() - 2 * passMs).toISOString());

  function register({ app, authEnabled }) {
    app.post("/api/messages/:messageId/open", (request, response) => {
      const userId = request.authenticatedLocalUserId ?? (authEnabled ? "" : request.body?.userId ?? "");
      const id = Number(request.params.messageId);
      const message = Number.isSafeInteger(id) && database.prepare("SELECT id, sender_id AS senderId, recipient_id AS recipientId, metadata_json AS payloadJson FROM messages WHERE id = ? AND content_type = 'media'").get(id);
      const payload = parse(message?.payloadJson);
      const people = message ? audience(message.recipientId).filter((person) => person !== message.senderId) : [];
      const linked = message && people.includes(userId) && isConnected(userId, message.recipientId === userId ? message.senderId : message.recipientId);
      if (!linked || payload.once !== true) return response.status(404).json({ error: "Message not found for this account." });
      const mediaId = payload.mediaIds?.[0];
      const pass = randomUUID();
      const first = database.prepare("INSERT OR IGNORE INTO once_views (message_id, user_id, media_id, pass, opened_at) VALUES (?, ?, ?, ?, ?)").run(id, userId, mediaId, pass, new Date().toISOString());
      if (Number(first.changes) !== 1) return response.status(410).json({ error: "You have already opened this photo." });
      const openedBy = database.prepare("SELECT user_id AS id FROM once_views WHERE message_id = ?").all(id).map((row) => row.id);
      database.prepare("UPDATE messages SET metadata_json = ? WHERE id = ?").run(JSON.stringify({ ...payload, openedBy }), id);
      if (people.every((person) => openedBy.includes(person))) database.prepare("UPDATE media_files SET view_once = 2 WHERE id = ?").run(mediaId);
      emitUserChange([message.senderId, message.recipientId], "message-updated", { messageId: id });
      response.json({ url: `/api/media/${encodeURIComponent(mediaId)}?${new URLSearchParams({ userId, once: pass, w: "1080" })}`, caption: typeof payload.caption === "string" ? payload.caption : "" });
    });
  }
  return { register, mark, view, allows, opensWithPass, finished };
}
