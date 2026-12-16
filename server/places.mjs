// Where a file that a device keeps came from: which chat, and what kind of file it is.
// Settings › Storage usage asks this for the files in its cache, to list the size per chat and to clear old files per kind of chat.

/** What a file is, from its name and type. */
export function typeOfFile({ name, mime }) {
  if (/^sticker-/.test(name)) return "sticker";
  if (/^image\//.test(mime)) return "photo";
  if (/^audio\//.test(mime)) return "voice";
  if (/^video\//.test(mime)) return "video";
  return "file";
}

export function createPlaces({ database, avatarOwner, isMember }) {
  const fileRow = database.prepare("SELECT id, owner_id AS ownerId, recipient_id AS recipientId, original_name AS name, mime_type AS mime FROM media_files WHERE id = ?");
  const personRow = database.prepare("SELECT name FROM users WHERE id = ?");
  const groupRow = database.prepare("SELECT kind FROM chat_groups WHERE id = ?");

  /** The place of one file for one viewer, or null when the file is unknown or not the viewer's to see. */
  function placeOf(mediaId, viewerId) {
    const file = fileRow.get(mediaId);
    if (!file) return null;
    const type = typeOfFile(file);
    if (avatarOwner(file.id)) return { kind: "profile", type };
    // Posts, stories and event covers have no chat.
    if (!file.recipientId) return { kind: "story", type };
    const group = groupRow.get(file.recipientId);
    if (group) {
      if (!isMember(file.recipientId, viewerId)) return null;
      return { kind: group.kind === "saved" ? "private" : "group", type, chatId: file.recipientId, chatName: personRow.get(file.recipientId)?.name ?? "" };
    }
    if (file.ownerId !== viewerId && file.recipientId !== viewerId) return null;
    const peer = file.ownerId === viewerId ? file.recipientId : file.ownerId;
    return { kind: "private", type, chatId: peer, chatName: personRow.get(peer)?.name ?? "" };
  }

  function register({ app, authEnabled }) {
    app.post("/api/storage/places", (request, response) => {
      const viewerId = String(request.authenticatedLocalUserId ?? (authEnabled ? "" : request.body?.userId) ?? "");
      if (!viewerId) return response.status(401).json({ error: "Sign in first." });
      const ids = Array.isArray(request.body?.ids) ? request.body.ids.filter((id) => typeof id === "string" && id.length > 0 && id.length <= 80).slice(0, 500) : [];
      const places = {};
      for (const id of ids) {
        const place = placeOf(id, viewerId);
        if (place) places[id] = place;
      }
      response.json({ places });
    });
  }

  return { register, placeOf };
}
