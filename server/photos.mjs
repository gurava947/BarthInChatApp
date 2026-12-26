// Smaller copies of photos: a face in a list needs 160 pixels and a photo in a chat about 1080, not the whole file.
// A copy is made the first time it is asked for (or right after the upload), kept in the store, and handed out from there.
// It uses sharp, which also runs in a Vercel function. Where sharp is missing the original is sent.
import { randomUUID } from "node:crypto";

/** The longest width of each copy, in pixels. */
export const photoWidths = [160, 480, 1080];
/** A photo this light gains nothing from a smaller copy for the width asked. */
const lightEnough = { 160: 12_000, 480: 45_000, 1080: 140_000 };
/** A GIF moves, and a copy would not. */
const canCopy = /^image\/(jpeg|png|webp|avif)$/;

export function createPhotoCopies({ database, mediaStore, keepAlive = (promise) => promise }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS photo_sizes (
      media_id TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
      width INTEGER NOT NULL,
      byte_size INTEGER NOT NULL,
      storage_name TEXT NOT NULL,
      PRIMARY KEY (media_id, width)
    );
  `);
  const list = database.prepare("SELECT width, byte_size AS bytes, storage_name AS name FROM photo_sizes WHERE media_id = ?");
  // A copy never changes once it is made, so what is known about a photo is kept.
  const known = new Map();
  const making = new Map();
  let sharp;
  const library = () => sharp ??= import("sharp").then(({ default: found }) => { found.concurrency(1); found.cache(false); return found; }, (error) => {
    console.warn("Photos are sent in full, sharp is missing:", error instanceof Error ? error.message : error);
    return null;
  });
  const sizesOf = (mediaId) => {
    let sizes = known.get(mediaId);
    if (!sizes) {
      sizes = new Map(list.all(mediaId).map((row) => [Number(row.width), { bytes: Number(row.bytes), name: row.name }]));
      if (known.size > 4000) known.clear();
      known.set(mediaId, sizes);
    }
    return sizes;
  };
  /** An empty name says that the original is the right answer for this width. */
  function note(mediaId, width, bytes, name) {
    const { changes } = database.prepare("INSERT OR IGNORE INTO photo_sizes (media_id, width, byte_size, storage_name) VALUES (?, ?, ?, ?)").run(mediaId, width, bytes, name);
    if (changes) sizesOf(mediaId).set(width, { bytes, name });
    else {
      // Another instance was quicker: its copy stays.
      if (name) mediaStore.remove(name);
      known.delete(mediaId);
    }
  }
  async function make(media, width, source) {
    const tool = await library();
    if (!tool) return null;
    const original = source ?? await (async () => {
      const file = await mediaStore.open(media.storage_name);
      return file ? Buffer.isBuffer(file.body) ? file.body : Buffer.concat(await file.body.toArray()) : null;
    })();
    if (!original) return null;
    let bytes = null;
    try {
      const picture = tool(original, { limitInputPixels: 60_000_000, failOn: "error" });
      // A moving WebP stays as it is.
      if (((await picture.metadata()).pages ?? 1) < 2) {
        bytes = await picture.rotate().resize({ width, height: width * 3, fit: "inside", withoutEnlargement: true }).webp({ quality: width > 480 ? 80 : 74, effort: 3 }).toBuffer();
      }
    } catch (error) {
      console.warn(`No smaller copy of photo ${media.id}:`, error instanceof Error ? error.message : error);
    }
    if (!bytes || bytes.length > original.length * 0.85) {
      note(media.id, width, 0, "");
      return null;
    }
    const name = `${media.storage_name.replace(/\.[a-z0-9]+$/i, "")}-w${width}-${randomUUID().slice(0, 8)}.webp`;
    // The person waiting gets the copy now; storing it goes on behind the answer.
    keepAlive(mediaStore.put(name, bytes, "image/webp").then(() => {
      // The photo may have been deleted meanwhile: then its copy goes too.
      if (database.prepare("SELECT 1 FROM media_files WHERE id = ?").get(media.id)) note(media.id, width, bytes.length, name);
      else mediaStore.remove(name);
    }).catch((error) => console.warn(`A smaller copy of photo ${media.id} could not be kept:`, error instanceof Error ? error.message : error)));
    return bytes;
  }
  /** One at a time for each photo and width, however many people ask at once. */
  function makeOnce(media, width, source) {
    const key = `${media.id}/${width}`;
    let job = making.get(key);
    if (!job) {
      job = make(media, width, source).finally(() => making.delete(key));
      making.set(key, job);
    }
    return job;
  }
  const copyable = (media, width) => canCopy.test(media.mime_type) && photoWidths.includes(width) && Number(media.byte_size) > lightEnough[width];

  return {
    /** Whether this server can make copies: it makes one, of a small red square. */
    async works() {
      const tool = await library();
      return Boolean(tool) && tool({ create: { width: 32, height: 32, channels: 3, background: "#c00" } }).resize(8).webp().toBuffer().then((bytes) => bytes.length > 20, () => false);
    },
    /** For ?w=: { name, bytes } of a kept copy, { body } of one just made, or null for the original. */
    async copyFor(media, asked) {
      const width = Number(asked);
      if (!copyable(media, width)) return null;
      const kept = sizesOf(media.id).get(width);
      if (kept) return kept.name ? kept : null;
      const body = await makeOnce(media, width);
      return body && { body };
    },
    /** Right after an upload, while the bytes are still here: the people in the chat then get the small copy at once. */
    prepare(media, source) {
      const widths = photoWidths.filter((width) => width > 160 && copyable(media, width));
      if (widths.length) keepAlive((async () => { for (const width of widths) await makeOnce(media, width, source); })().catch(() => undefined));
    },
    namesOf: (mediaId) => list.all(mediaId).map((row) => row.name).filter(Boolean),
    copiesOwnedBy: (userId) => database.prepare("SELECT photo_sizes.storage_name AS name FROM photo_sizes JOIN media_files ON media_files.id = photo_sizes.media_id WHERE media_files.owner_id = ?").all(userId).map((row) => row.name).filter(Boolean),
    /** Before a photo is deleted: its copies leave the store too. */
    forget(mediaId) {
      for (const { name } of list.all(mediaId)) if (name) mediaStore.remove(name);
      known.delete(mediaId);
    },
  };
}
