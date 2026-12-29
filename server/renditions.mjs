// Smaller copies of videos, so that a phone on 3G gets a light one and a phone on 5G the full one, and one still picture of
// each video, so that a grid of videos loads pictures instead. They are made with ffmpeg, one video at a time and at the
// lowest priority, on a server that has it (the AWS image does; a Vercel function does not, and only hands out what is
// there: both use the same database and bucket).
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { setPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** The short side of each copy, its bit rate and the bit rate of its sound. */
export const copies = [
  { height: 240, video: 260, audio: 40, fps: 24 },
  { height: 480, video: 850, audio: 72, fps: 30 },
  { height: 720, video: 2200, audio: 112, fps: 30 },
];
/** `height` of the still picture. */
export const stillHeight = 0;
/** A video this small is as light as its copies would be. */
const leaveAlone = 500 * 1024;

/** Which copies are worth making of a video this tall (its short side), this heavy (kbit/s) and in this format. */
export function wanted({ short, kbps, codec }) {
  const playsEverywhere = codec === "h264";
  return copies.filter((copy) => copy.height < short - 40
    ? kbps > copy.video * 1.25 || !playsEverywhere
    // At its own size a copy only helps when the original is much heavier, or in a format some phones cannot play.
    : copy.height <= short + 40 && (kbps > copy.video * 1.6 || !playsEverywhere));
}

/**
 * The copy for what was asked, or null for the original. A copy is only left out when the original is as light itself (see
 * wanted), so where the one that was asked for is missing the original is the right answer, never a smaller copy.
 */
export function pick(sizes, asked, originalBytes) {
  return sizes.find((size) => size.height !== stillHeight && size.height === asked && size.bytes < originalBytes) ?? null;
}

const run = (command, args, limit = 15 * 60_000) => new Promise((resolve, reject) => {
  // "nice": the people using INChat come first. Windows has no nice of its own, and the one Git brings drops the quotes in
  // the scale filter ("Filter not found"), so there the program starts directly and gets the low priority afterwards.
  const direct = process.platform === "win32";
  const child = direct ? spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] }) : spawn("nice", ["-n", "15", command, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  if (direct && child.pid) try { setPriority(child.pid, 15); } catch { /* a lower priority is a courtesy, not a need */ }
  let out = "";
  let problem = "";
  const timer = setTimeout(() => child.kill("SIGKILL"), limit);
  child.stdout.on("data", (part) => { out += part; });
  child.stderr.on("data", (part) => { problem = (problem + part).slice(-600); });
  child.on("error", (error) => { clearTimeout(timer); reject(error); });
  child.on("close", (code) => { clearTimeout(timer); if (code === 0) resolve(out); else reject(new Error(`${command} stopped with ${code}: ${problem.trim().split("\n").pop()}`)); });
});

async function look(file) {
  const found = JSON.parse(await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration,size", "-of", "json", file], 60_000));
  const video = found.streams?.find((stream) => stream.codec_type === "video");
  if (!video?.width) throw new Error("No picture in this video.");
  const seconds = Math.max(0.5, Number(found.format?.duration) || 0.5);
  return { short: Math.min(video.width, video.height), codec: video.codec_name, seconds, kbps: (Number(found.format?.size) * 8) / 1000 / seconds };
}

export function createRenditions({ database, mediaStore, every = 60_000 }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS media_sizes (
      media_id TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
      height INTEGER NOT NULL,
      byte_size INTEGER NOT NULL,
      storage_name TEXT NOT NULL,
      PRIMARY KEY (media_id, height)
    );
    CREATE TABLE IF NOT EXISTS media_jobs (
      media_id TEXT PRIMARY KEY REFERENCES media_files(id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      tries INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
  const list = database.prepare("SELECT height, byte_size AS bytes, storage_name AS name FROM media_sizes WHERE media_id = ?");
  // Asked for with every video that starts: kept for a while, so a feed does not ask the database again and again.
  const known = new Map();
  const sizesOf = (mediaId) => {
    const kept = known.get(mediaId);
    if (kept && kept.until > Date.now()) return kept.sizes;
    const sizes = list.all(mediaId).map((row) => ({ height: Number(row.height), bytes: Number(row.bytes), name: row.name }));
    if (known.size > 3000) known.clear();
    known.set(mediaId, { sizes, until: Date.now() + (sizes.length ? 3_600_000 : 60_000) });
    return sizes;
  };

  const canMake = process.env.INCHAT_RENDITIONS !== "off" && !process.env.VERCEL && spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0
    && spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
  let working = false;
  let timer = null;

  /** Takes the newest video that has no copies yet. Another server that is quicker keeps it. */
  function claim() {
    const now = new Date().toISOString();
    const fresh = database.prepare(`
      SELECT media_files.id, media_files.storage_name AS name FROM media_files LEFT JOIN media_jobs ON media_jobs.media_id = media_files.id
      WHERE media_files.mime_type LIKE 'video/%' AND media_files.byte_size > ? AND media_jobs.media_id IS NULL
      ORDER BY media_files.created_at DESC LIMIT 1
    `).get(leaveAlone);
    if (fresh) return database.prepare("INSERT OR IGNORE INTO media_jobs (media_id, state, tries, updated_at) VALUES (?, 'working', 1, ?)").run(fresh.id, now).changes ? fresh : null;
    // One that was cut off (the server restarted) gets another try after half an hour, three in all.
    const old = new Date(Date.now() - 30 * 60_000).toISOString();
    const left = database.prepare(`
      SELECT media_files.id, media_files.storage_name AS name, media_jobs.updated_at AS seen FROM media_jobs JOIN media_files ON media_files.id = media_jobs.media_id
      WHERE media_jobs.state = 'working' AND media_jobs.tries < 3 AND media_jobs.updated_at < ? LIMIT 1
    `).get(old);
    return left && database.prepare("UPDATE media_jobs SET tries = tries + 1, updated_at = ? WHERE media_id = ? AND updated_at = ?").run(now, left.id, left.seen).changes ? left : null;
  }

  async function make({ id, name }) {
    const folder = await mkdtemp(join(tmpdir(), "inchat-video-"));
    const made = [];
    try {
      const source = join(folder, "source");
      const file = await mediaStore.open(name);
      if (!file) throw new Error("The file is gone.");
      await pipeline(Buffer.isBuffer(file.body) ? Readable.from([file.body]) : file.body, createWriteStream(source));
      const about = await look(source);
      const base = name.replace(/\.[a-z0-9]+$/i, "");
      const keep = async (height, path, type, extension) => {
        const { size } = await stat(path);
        const storageName = `${base}-${height || "still"}-${randomUUID().slice(0, 8)}${extension}`;
        await mediaStore.put(storageName, await readFile(path), type);
        made.push({ height, size, storageName });
      };
      const still = join(folder, "still.jpg");
      await run("ffmpeg", ["-v", "error", "-y", "-threads", "1", "-ss", String(Math.min(0.4, about.seconds / 3)), "-i", source, "-frames:v", "1", "-vf", "scale='if(gt(iw,ih),-2,min(480,iw))':'if(gt(iw,ih),min(480,ih),-2)'", "-q:v", "5", still], 60_000);
      await keep(stillHeight, still, "image/jpeg", ".jpg");
      for (const copy of wanted(about)) {
        const path = join(folder, `${copy.height}.mp4`);
        await run("ffmpeg", ["-v", "error", "-y", "-threads", "1", "-i", source, "-map", "0:v:0", "-map", "0:a:0?",
          "-vf", `scale='if(gt(iw,ih),-2,min(${copy.height},iw))':'if(gt(iw,ih),min(${copy.height},ih),-2)',fps='min(${copy.fps},source_fps)',format=yuv420p`,
          "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-threads", "1", "-crf", "24", "-maxrate", `${copy.video}k`, "-bufsize", `${copy.video * 2}k`, "-g", "60",
          "-c:a", "aac", "-b:a", `${copy.audio}k`, "-ac", "2",
          // The index comes first, so a video starts before it has all arrived.
          "-movflags", "+faststart", path]);
        await keep(copy.height, path, "video/mp4", ".mp4");
      }
      // The post may have been deleted meanwhile: then its copies go too.
      if (!database.prepare("SELECT 1 FROM media_files WHERE id = ?").get(id)) throw new Error("The video was deleted meanwhile.");
      for (const { height, size, storageName } of made) database.prepare("INSERT OR IGNORE INTO media_sizes (media_id, height, byte_size, storage_name) VALUES (?, ?, ?, ?)").run(id, height, size, storageName);
      known.delete(id);
      database.prepare("UPDATE media_jobs SET state = 'done', updated_at = ? WHERE media_id = ?").run(new Date().toISOString(), id);
    } catch (error) {
      for (const { storageName } of made) mediaStore.remove(storageName);
      throw error;
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  async function work() {
    if (working || !canMake) return;
    working = true;
    let next = null;
    try {
      next = claim();
      if (next) await make(next);
    } catch (error) {
      console.warn("Could not make smaller copies of a video:", error instanceof Error ? error.message : error);
      if (next) try { database.prepare("UPDATE media_jobs SET state = 'failed', updated_at = ? WHERE media_id = ?").run(new Date().toISOString(), next.id); } catch { /* the next look tries again */ }
    } finally {
      working = false;
      // With more waiting it goes on soon; with nothing to do it looks once a minute.
      if (timer !== null) wait(next ? 1500 : every);
    }
  }
  function wait(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => void work(), ms);
    timer.unref();
  }

  return {
    canMake,
    start() { if (canMake) wait(8000); },
    /** A video has just been uploaded. */
    poke() { if (canMake && timer !== null && !working) wait(1500); },
    work,
    sizesOf,
    /** The stored copy to send for a wish such as ?h=480, the still picture for ?h=0, or null for the original. */
    copyFor(media, asked) {
      if (!/^video\//.test(media.mime_type) || !/^\d{1,4}$/.test(String(asked ?? ""))) return null;
      const sizes = sizesOf(media.id);
      return Number(asked) === stillHeight ? sizes.find((size) => size.height === stillHeight) ?? null : pick(sizes, Number(asked), Number(media.byte_size));
    },
    /** A copy that a phone made of its own video (see /api/media/:id/copy). False when there is one already. */
    async add(media, height, bytes, type) {
      if (list.all(media.id).some((row) => Number(row.height) === height)) return false;
      const name = `${media.storage_name.replace(/\.[a-z0-9]+$/i, "")}-${height || "still"}-${randomUUID().slice(0, 8)}${height ? ".mp4" : ".jpg"}`;
      await mediaStore.put(name, bytes, type);
      const { changes } = database.prepare("INSERT OR IGNORE INTO media_sizes (media_id, height, byte_size, storage_name) VALUES (?, ?, ?, ?)").run(media.id, height, bytes.length, name);
      known.delete(media.id);
      if (!changes) mediaStore.remove(name);
      return Boolean(changes);
    },
    /** The stored names of all copies of one person's videos, for when the account is deleted. */
    copiesOwnedBy: (userId) => database.prepare("SELECT media_sizes.storage_name AS name FROM media_sizes JOIN media_files ON media_files.id = media_sizes.media_id WHERE media_files.owner_id = ?").all(userId).map((row) => row.name),
    /** Before a video is deleted: its copies leave the store too. */
    forget(mediaId) {
      for (const { name } of list.all(mediaId)) mediaStore.remove(name);
      known.delete(mediaId);
    },
  };
}
