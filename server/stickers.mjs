// The stickers a person made from photos. The picture is a file of theirs like any other; this only remembers which ones
// they keep, so that all their devices show the same.
const most = 60;

export function createStickers({ database, mediaById, emitUserChange, cleanupMedia }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS stickers (
      media_id TEXT PRIMARY KEY REFERENCES media_files(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS stickers_owner_idx ON stickers(user_id, created_at);
  `);
  const keeps = (mediaId) => Boolean(database.prepare("SELECT 1 FROM stickers WHERE media_id = ?").get(mediaId));
  const listOf = (userId) => database.prepare("SELECT media_id AS id FROM stickers WHERE user_id = ? ORDER BY created_at DESC, media_id DESC").all(userId).map((row) => mediaById(row.id, userId)).filter(Boolean);

  function register({ app, actor }) {
    app.get("/api/stickers", (request, response) => {
      const userId = actor(request);
      if (!userId) return response.status(400).json({ error: "A valid account is required." });
      response.json({ stickers: listOf(userId) });
    });
    app.post("/api/stickers", (request, response) => {
      const userId = actor(request);
      const media = database.prepare("SELECT id, mime_type AS type, byte_size AS size FROM media_files WHERE id = ? AND owner_id = ? AND recipient_id IS NULL").get(String(request.body?.mediaId ?? ""), userId);
      if (!media) return response.status(404).json({ error: "Media file not found for this account." });
      if (!/^image\/(png|webp|jpeg|gif)$/.test(media.type) || Number(media.size) > 1_000_000) return response.status(400).json({ error: "A sticker is a small picture." });
      if (!keeps(media.id) && Number(database.prepare("SELECT COUNT(*) AS count FROM stickers WHERE user_id = ?").get(userId).count) >= most) {
        return response.status(409).json({ error: "There is no room for more stickers. Remove one first." });
      }
      database.prepare("INSERT OR IGNORE INTO stickers (media_id, user_id, created_at) VALUES (?, ?, ?)").run(media.id, userId, new Date().toISOString());
      emitUserChange([userId], "stickers");
      response.status(201).json({ stickers: listOf(userId) });
    });
    app.delete("/api/stickers/:mediaId", (request, response) => {
      const userId = actor(request);
      const { changes } = database.prepare("DELETE FROM stickers WHERE media_id = ? AND user_id = ?").run(request.params.mediaId, userId);
      if (!changes) return response.status(404).json({ error: "Sticker not found for this account." });
      cleanupMedia(request.params.mediaId, userId);
      emitUserChange([userId], "stickers");
      response.json({ stickers: listOf(userId) });
    });
  }
  return { register, keeps };
}
