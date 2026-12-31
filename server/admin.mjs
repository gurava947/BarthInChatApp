// The one account that runs INChat: the one that signed in with the email INCHAT_ADMIN_EMAIL. Being it is decided here, on
// the server, on every request; the app only shows or hides a page.
// It counts and lists the accounts, stops one, takes a post away, reads what was reported, and writes to people who were not
// asked first. It has no way to other people's chats: nothing here reads a message, and an encrypted one could not be read.
export function createAdmin({ database, email = "" }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS stopped_accounts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
  `);
  if (!database.prepare("PRAGMA table_info(reports)").all().some((one) => one.name === "handled_at")) database.exec("ALTER TABLE reports ADD COLUMN handled_at TEXT");

  const address = (email ?? "").trim().toLowerCase();
  const whoSql = "SELECT id FROM users WHERE email = ? COLLATE NOCASE";
  const whoRow = database.prepare(whoSql);
  const stoppedRow = database.prepare("SELECT 1 FROM stopped_accounts WHERE user_id = ?");
  const reportedMedia = database.prepare(`
    SELECT 1 FROM posts JOIN reports ON reports.target_id = 'post:' || posts.id AND reports.handled_at IS NULL
    WHERE posts.media_id = ? OR posts.id IN (SELECT post_id FROM post_media WHERE media_id = ?)
  `);
  const isAdmin = (userId) => Boolean(address && userId) && whoRow.get(address)?.id === userId;
  const isStopped = (userId) => Boolean(stoppedRow.get(userId));
  const inReportedPost = (mediaId) => Boolean(reportedMedia.get(mediaId, mediaId));
  /** Who the admin is, as a part of a plan for readRound (server/reads.mjs). */
  const whoQuery = () => [whoSql, [address]];

  const people = "users.email NOT LIKE '%@groups.invalid'";
  const pageOf = 50;

  function register({ app, known, blocked, isPrivate, canSeePosts, mediaById, removePost, emitUserChange, emitConnectionChanged, shutOut }) {
    // For everyone else these addresses do not exist.
    app.use("/api/admin", (request, response, next) => {
      if (!isAdmin(request.authenticatedLocalUserId)) return response.status(404).json({ error: "Not found." });
      response.setHeader("Cache-Control", "no-store");
      next();
    });

    app.get("/api/admin/overview", (_request, response) => {
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const counts = database.prepare(`
        SELECT (SELECT COUNT(*) FROM users WHERE ${people}) AS people,
          (SELECT COUNT(*) FROM users WHERE ${people} AND created_at > ?) AS newPeople,
          (SELECT COUNT(DISTINCT user_id) FROM sign_ins WHERE seen_at > ?) AS activePeople,
          (SELECT COUNT(*) FROM stopped_accounts) AS stopped,
          (SELECT COUNT(*) FROM posts WHERE kind = 'post') AS posts,
          (SELECT COUNT(*) FROM posts WHERE kind = 'reel') AS reels,
          (SELECT COUNT(*) FROM reports WHERE handled_at IS NULL) AS reports
      `).get(weekAgo, weekAgo);
      response.json(Object.fromEntries(Object.entries(counts).map(([name, count]) => [name, Number(count)])));
    });

    app.get("/api/admin/people", (request, response) => {
      const words = typeof request.query.q === "string" ? request.query.q.trim().toLowerCase().replace(/^@/, "").slice(0, 60) : "";
      const skip = Math.max(0, Math.trunc(Number(request.query.skip)) || 0);
      const like = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
      const rows = database.prepare(`
        SELECT users.id, users.name, users.created_at AS createdAt, profiles.username AS username, stopped_accounts.created_at AS stoppedAt,
          (SELECT COUNT(*) FROM posts WHERE posts.author_id = users.id) AS posts
        FROM users LEFT JOIN profiles ON profiles.user_id = users.id LEFT JOIN stopped_accounts ON stopped_accounts.user_id = users.id
        WHERE ${people} AND (lower(users.name) LIKE ? ESCAPE '\\' OR lower(COALESCE(profiles.username, '')) LIKE ? ESCAPE '\\')
        ORDER BY users.created_at DESC, users.id LIMIT ${pageOf + 1} OFFSET ?
      `).all(like, like, skip);
      response.json({
        people: rows.slice(0, pageOf).map((row) => ({ id: row.id, name: row.name, username: row.username ?? "", createdAt: row.createdAt, posts: Number(row.posts), stopped: Boolean(row.stoppedAt) })),
        more: rows.length > pageOf,
      });
    });

    app.put("/api/admin/people/:personId/stopped", (request, response) => {
      const { personId } = request.params;
      if (!known(personId) || personId === request.authenticatedLocalUserId) return response.status(400).json({ error: "Choose another account." });
      const stopped = request.body?.stopped === true;
      if (stopped) {
        database.prepare("INSERT OR IGNORE INTO stopped_accounts (user_id, created_at) VALUES (?, ?)").run(personId, new Date().toISOString());
        shutOut(personId);
      } else database.prepare("DELETE FROM stopped_accounts WHERE user_id = ?").run(personId);
      response.json({ stopped });
    });

    app.post("/api/admin/chats", (request, response) => {
      const userId = request.authenticatedLocalUserId;
      const personId = request.body?.personId;
      if (typeof personId !== "string" || !known(personId) || personId === userId) return response.status(400).json({ error: "Choose another account." });
      if (blocked(userId, personId)) return response.status(403).json({ error: "One of you has blocked the other." });
      const [first, second] = [userId, personId].sort();
      const made = database.prepare("INSERT OR IGNORE INTO admin_chats (user_a_id, user_b_id, created_at) VALUES (?, ?, ?)").run(first, second, new Date().toISOString());
      if (Number(made.changes)) emitConnectionChanged([userId, personId]);
      response.status(201).json({ chatId: personId });
    });

    const reportOf = database.prepare("SELECT 1 FROM reports WHERE target_id = ?");
    app.delete("/api/admin/posts/:postId", (request, response) => {
      const userId = request.authenticatedLocalUserId;
      const { postId } = request.params;
      const post = database.prepare("SELECT author_id AS authorId, media_id AS mediaId FROM posts WHERE id = ?").get(postId);
      // Blocking the admin keeps no public post up. One of a private account goes only when a person who sees it has reported it.
      if (!post || !(!isPrivate(post.authorId) || canSeePosts(post.authorId, userId) || reportOf.get(`post:${postId}`))) return response.status(404).json({ error: "This post is not there any more." });
      removePost(postId, post.authorId, post.mediaId);
      database.prepare("UPDATE reports SET handled_at = ? WHERE target_id = ? AND handled_at IS NULL").run(new Date().toISOString(), `post:${postId}`);
      emitUserChange([userId, post.authorId], "feed", { postId });
      response.json({ deleted: true });
    });

    app.get("/api/admin/reports", (request, response) => {
      const userId = request.authenticatedLocalUserId;
      const rows = database.prepare(`
        SELECT reports.id, reports.reason, reports.details, reports.created_at AS createdAt, reports.target_id AS targetId,
          reporters.id AS reporterId, reporters.name AS reporterName,
          posts.id AS postId, posts.kind AS postKind, posts.body AS postText, posts.media_id AS postMedia,
          persons.id AS personId, persons.name AS personName, stopped_accounts.created_at AS stoppedAt
        FROM reports
        LEFT JOIN users AS reporters ON reporters.id = reports.reporter_id
        LEFT JOIN posts ON reports.target_id = 'post:' || posts.id
        LEFT JOIN users AS persons ON persons.id = COALESCE(posts.author_id, reports.target_id)
        LEFT JOIN stopped_accounts ON stopped_accounts.user_id = persons.id
        WHERE reports.handled_at IS NULL ORDER BY reports.id DESC LIMIT 100
      `).all();
      response.json({
        reports: rows.map((row) => ({
          id: Number(row.id), reason: row.reason, details: row.details, createdAt: row.createdAt,
          reporter: { id: row.reporterId ?? "", name: row.reporterName ?? "" },
          target: {
            kind: row.targetId.startsWith("post:") ? row.postKind ?? "post" : "person",
            id: row.targetId.replace(/^post:/, ""),
            personId: row.personId ?? "", name: row.personName ?? "", stopped: Boolean(row.stoppedAt),
            gone: row.targetId.startsWith("post:") ? !row.postId : !row.personId,
            text: row.postText ?? "",
            media: row.postMedia ? mediaById(row.postMedia, userId) : null,
          },
        })),
      });
    });

    app.put("/api/admin/reports/:reportId", (request, response) => {
      const id = Number(request.params.reportId);
      const done = Number.isSafeInteger(id) && database.prepare("UPDATE reports SET handled_at = ? WHERE id = ?").run(request.body?.handled === true ? new Date().toISOString() : null, id);
      if (!done || !Number(done.changes)) return response.status(404).json({ error: "This report is not there any more." });
      response.json({ handled: request.body?.handled === true });
    });
  }

  return { register, isAdmin, isStopped, inReportedPost, whoQuery };
}
