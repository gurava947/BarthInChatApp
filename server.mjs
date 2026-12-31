import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { basename, extname, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import express from "express";
import { createClient } from "@supabase/supabase-js";
import { Server } from "socket.io";
import { createAccount, phoneEmailDomain } from "./account.mjs";
import { createFeatures } from "./features.mjs";
import { createGroups, groupEmailDomain } from "./groups.mjs";
import { createAdmin } from "./server/admin.mjs";
import { createGifs } from "./server/gifs.mjs";
import { createDeleting } from "./server/deleting.mjs";
import { createStickers } from "./server/stickers.mjs";
import { createLinkCheck } from "./server/linkcheck.mjs";
import { createPlaces } from "./server/places.mjs";
import { createAutomation } from "./server/automation.mjs";
import { createOnce } from "./server/once.mjs";
import { createScheduled } from "./server/scheduled.mjs";
import { createPhotoCopies } from "./server/photos.mjs";
import { createRenditions } from "./server/renditions.mjs";
import { createDevices } from "./server/devices.mjs";
import { contentSecurityPolicy } from "./server/csp.mjs";
import { createE2ee, sealedEvent } from "./server/e2ee.mjs";
import { createLimits } from "./server/limits.mjs";
import { awayGraceMs, lookAtCall, ringingGraceMs } from "./server/calls.mjs";
import { turnSeconds, turnServers } from "./server/turn.mjs";
import { createHostedRealtime } from "./server/hosted-realtime.mjs";
import { createBlobStore, createDiskStore, createS3Store, partSizes } from "./server/media-store.mjs";
import { createPostgresDatabase } from "./server/pg.mjs";
import { createReader } from "./server/reads.mjs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Accept the same Supabase setting names as vite.config.ts (plain, VITE_ and NEXT_PUBLIC_; publishable or anon key).
const firstEnv = (...names) => names.map((name) => process.env[name]?.trim()).find(Boolean);
const supabaseUrl = firstEnv("SUPABASE_URL", "VITE_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL");
const supabasePublishableKey = firstEnv("SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY", "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY");
const supabaseAuth = supabaseUrl && supabasePublishableKey
  ? createClient(supabaseUrl, supabasePublishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  : null;
if (process.env.NODE_ENV === "production" && !supabaseAuth) {
  throw new Error("Supabase URL and publishable key are required in production.");
}

// Hosted (Vercel functions): Postgres replaces the SQLite file, Blob replaces the uploads folder, and
// Supabase Realtime plus HTTP replace Socket.IO, because a function keeps no files, memory or sockets.
const hosted = Boolean(process.env.VERCEL) || process.env.INCHAT_HOSTED === "1";
const databaseUrl = firstEnv("DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL");
if (hosted && !databaseUrl) throw new Error("The hosted server needs a Postgres connection string in DATABASE_URL.");
if (hosted && !supabaseAuth) throw new Error("The hosted server needs the Supabase URL and publishable key.");
let keepAlive = (promise) => promise;
if (process.env.VERCEL) ({ waitUntil: keepAlive } = await import("@vercel/functions"));

const port = Number(process.env.PORT ?? process.env.INCHAT_PORT ?? 3005);
const databasePath = resolve(process.env.INCHAT_DB_PATH ?? "data/inchat.sqlite");
const uploadsDirectory = resolve(process.env.INCHAT_UPLOAD_DIR ?? "data/uploads");
// The same themes the whole app can wear (src/theme/themes.ts): an own theme is a colour and, after a dash, a base look other than Day.
const ownTheme = /^app-own-[0-9a-f]{6}(-(dim|night|pale))?$/;
// "mix-" is a wallpaper made in the wallpaper studio: a pattern (or plain), the angle, and one to four colours.
const ownWallpaper = /^(photo-[\w-]{1,64}|hex-[0-9a-f]{6}|scene-[1-6]|pattern-(doodle|dots|waves|stars|hearts|leaves|kolam|tiles)|app-own-[0-9a-f]{6}(-(dim|night|pale))?|mix-(plain|doodle|dots|waves|stars|hearts|leaves|kolam|tiles)-\d{1,3}(-[0-9a-f]{6}){1,4})$/;
const appThemes = ["normal", "inchat", "ocean", "forest", "sunset", "rose", "lavender", "coffee", "midnight", "aurora", "waves", "stars", "petals"].map((id) => `app-${id}`);
const validBubbleThemes = new Set([
  "app",
  ...appThemes,
  "featured-1", "featured-2", "featured-3", "featured-4",
  "nature-1", "nature-2", "nature-3", "nature-4",
  "live-1", "live-2", "live-3", "live-4",
  "minimal-1", "minimal-2", "minimal-3", "minimal-4",
  "doodle-1", "doodle-2", "doodle-3", "doodle-4",
]);
const validWallpaperThemes = new Set([
  ...appThemes,
  "none",
  "featured-1", "featured-2", "featured-3", "featured-4",
  "nature-1", "nature-2", "nature-3", "nature-4",
  "live-1", "live-2", "live-3", "live-4",
  "vibrant-1", "vibrant-2", "vibrant-3", "vibrant-4",
  "gradient-1", "gradient-2", "gradient-3", "gradient-4",
  "colour-1", "colour-2", "colour-3",
]);
const defaultChatTheme = { bubble: "featured-1", wallpaper: "none" };
const legacyChatThemes = {
  default: defaultChatTheme,
  mint: { bubble: "minimal-3", wallpaper: "none" },
  sunset: { bubble: "nature-2", wallpaper: "gradient-4" },
  midnight: { bubble: "live-3", wallpaper: "live-3" },
};
async function openDatabase() {
  if (hosted) {
    const schema = process.env.INCHAT_DB_SCHEMA ?? (process.env.VERCEL_ENV === "preview" ? "inchat_preview" : "inchat");
    const postgres = createPostgresDatabase({ connectionString: databaseUrl, schema });
    postgres.exec("SELECT pg_advisory_lock(823100)"); // one instance at a time creates the tables
    return postgres;
  }
  const { DatabaseSync } = await import("node:sqlite");
  mkdirSync(resolve(databasePath, ".."), { recursive: true });
  return new DatabaseSync(databasePath);
}
const database = await openDatabase();
// Reads that do not depend on each other are asked together (server/reads.mjs).
const { readMany, readRound, chunked } = createReader(database);
database.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    caller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('voice', 'video')),
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed',
    accepted_at TEXT,
    ended_at TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS connections (
    user_a_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_a_id, user_b_id),
    CHECK (user_a_id < user_b_id)
  );
  CREATE TABLE IF NOT EXISTS connection_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at TEXT NOT NULL,
    handled_at TEXT,
    CHECK (sender_id != recipient_id)
  );
  CREATE INDEX IF NOT EXISTS messages_pair_idx ON messages(sender_id, recipient_id, created_at);
  CREATE INDEX IF NOT EXISTS messages_sender_recipient_id_idx ON messages(sender_id, recipient_id, id);
  CREATE INDEX IF NOT EXISTS messages_recipient_sender_id_idx ON messages(recipient_id, sender_id, id);
  CREATE INDEX IF NOT EXISTS calls_pair_idx ON calls(caller_id, recipient_id, created_at);
  CREATE INDEX IF NOT EXISTS connection_requests_recipient_idx ON connection_requests(recipient_id, status, created_at);
  CREATE UNIQUE INDEX IF NOT EXISTS one_pending_request_per_direction_idx
    ON connection_requests(sender_id, recipient_id) WHERE status = 'pending';
`);
database.exec(`
  CREATE TABLE IF NOT EXISTS hidden_messages (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    hidden_at TEXT NOT NULL,
    PRIMARY KEY (user_id, message_id)
  );
  CREATE TABLE IF NOT EXISTS hidden_calls (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    call_id INTEGER NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
    hidden_at TEXT NOT NULL,
    PRIMARY KEY (user_id, call_id)
  );
`);
const userColumns = new Set(database.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
if (!userColumns.has("last_seen_at")) database.exec("ALTER TABLE users ADD COLUMN last_seen_at TEXT");
const callColumns = new Set(database.prepare("PRAGMA table_info(calls)").all().map((column) => column.name));
if (!callColumns.has("status")) database.exec("ALTER TABLE calls ADD COLUMN status TEXT NOT NULL DEFAULT 'completed'");
if (!callColumns.has("accepted_at")) database.exec("ALTER TABLE calls ADD COLUMN accepted_at TEXT");
if (!callColumns.has("ended_at")) database.exec("ALTER TABLE calls ADD COLUMN ended_at TEXT");
if (!callColumns.has("duration_seconds")) database.exec("ALTER TABLE calls ADD COLUMN duration_seconds INTEGER NOT NULL DEFAULT 0");
// Calls live in this process's memory locally, so a restart ends them. Hosted instances start often and must not.
if (!hosted) {
  const serverRestartedAt = new Date().toISOString();
  database.prepare("UPDATE calls SET status = 'missed', ended_at = COALESCE(ended_at, ?) WHERE status = 'ringing'").run(serverRestartedAt);
  database.prepare("UPDATE calls SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE status = 'active'").run(serverRestartedAt);
}

const messageColumns = new Set(database.prepare("PRAGMA table_info(messages)").all().map((column) => column.name));
if (!messageColumns.has("content_type")) database.exec("ALTER TABLE messages ADD COLUMN content_type TEXT NOT NULL DEFAULT 'text'");
if (!messageColumns.has("metadata_json")) database.exec("ALTER TABLE messages ADD COLUMN metadata_json TEXT");
// The browser's own id for a message it sends, so that sending it again never makes a second copy.
if (!messageColumns.has("client_id")) database.exec("ALTER TABLE messages ADD COLUMN client_id TEXT");
database.exec("CREATE UNIQUE INDEX IF NOT EXISTS messages_client_id_idx ON messages(sender_id, client_id) WHERE client_id IS NOT NULL");
database.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('post', 'reel')),
    body TEXT NOT NULL,
    media_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS posts_created_idx ON posts(created_at DESC);
  CREATE INDEX IF NOT EXISTS posts_author_idx ON posts(author_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS posts_media_idx ON posts(media_id);
  CREATE TABLE IF NOT EXISTS post_media (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    place INTEGER NOT NULL,
    media_id TEXT NOT NULL,
    PRIMARY KEY (post_id, place)
  );
  CREATE INDEX IF NOT EXISTS post_media_media_idx ON post_media(media_id);
  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id TEXT REFERENCES post_comments(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS post_comments_post_idx ON post_comments(post_id, created_at);
  CREATE TABLE IF NOT EXISTS post_mentions (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    comment_id TEXT NOT NULL DEFAULT '',
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, comment_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS post_mentions_user_idx ON post_mentions(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS post_reposts (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS saved_posts (
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS watched_posts (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS watched_posts_time_idx ON watched_posts(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at TEXT NOT NULL,
    handled_at TEXT,
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id != followee_id)
  );
  CREATE INDEX IF NOT EXISTS follows_incoming_idx ON follows(followee_id, status, created_at);
  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    media_id TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS stories_expiry_idx ON stories(expires_at);
  CREATE INDEX IF NOT EXISTS stories_media_idx ON stories(media_id);
  CREATE TABLE IF NOT EXISTS story_archive (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    had_media INTEGER NOT NULL DEFAULT 0,
    audience TEXT NOT NULL DEFAULT 'all',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS story_archive_author_idx ON story_archive(author_id, created_at);
  CREATE TABLE IF NOT EXISTS story_views (
    story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    viewed_at TEXT NOT NULL,
    PRIMARY KEY (story_id, viewer_id)
  );
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS notes_expiry_idx ON notes(expires_at);
  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    storage_name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_preferences (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    theme_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, peer_id),
    CHECK (user_id != peer_id)
  );
  CREATE TABLE IF NOT EXISTS chat_reads (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_message_id INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, peer_id),
    CHECK (user_id != peer_id)
  );
  -- How far the other person's messages have reached this one's device: two ticks for their sender.
  CREATE TABLE IF NOT EXISTS chat_deliveries (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_message_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, peer_id)
  );
  CREATE TABLE IF NOT EXISTS live_location_shares (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    latitude REAL,
    longitude REAL,
    accuracy REAL,
    created_at TEXT NOT NULL,
    updated_at TEXT,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    CHECK (sender_id != recipient_id)
  );
  CREATE INDEX IF NOT EXISTS live_locations_pair_idx ON live_location_shares(sender_id, recipient_id, expires_at);
  CREATE TABLE IF NOT EXISTS poll_votes (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option_index INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS poll_choices (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    option_index INTEGER NOT NULL,
    PRIMARY KEY (message_id, user_id, option_index)
  );
  CREATE TABLE IF NOT EXISTS event_rsvps (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('going', 'maybe', 'declined')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id)
  );
`);

// A picture's size as its sender's device measured it, so that a chat keeps its place while it loads.
if (!database.prepare("PRAGMA table_info(media_files)").all().some((column) => column.name === "width")) {
  database.exec("ALTER TABLE media_files ADD COLUMN width INTEGER");
  database.exec("ALTER TABLE media_files ADD COLUMN height INTEGER");
}
if (!database.prepare("PRAGMA table_info(stories)").all().some((column) => column.name === "audience")) {
  database.exec("ALTER TABLE stories ADD COLUMN audience TEXT NOT NULL DEFAULT 'all'");
}

// Files go to a private S3 bucket when S3_BUCKET, S3_REGION (or S3_ENDPOINT), S3_ACCESS_KEY_ID and
// S3_SECRET_ACCESS_KEY are all set; S3_ENDPOINT points at another S3-compatible service such as Cloudflare R2.
// Otherwise they go where they always went: Vercel Blob when hosted, a folder when not.
// A file that is not in the bucket is looked for in that older store, so earlier uploads keep working.
const s3 = {
  bucket: firstEnv("S3_BUCKET"),
  region: firstEnv("S3_REGION"),
  accessKeyId: firstEnv("S3_ACCESS_KEY_ID"),
  secretAccessKey: firstEnv("S3_SECRET_ACCESS_KEY"),
  endpoint: firstEnv("S3_ENDPOINT"),
};
const s3Missing = [["S3_BUCKET", s3.bucket], ["S3_REGION or S3_ENDPOINT", s3.region || s3.endpoint], ["S3_ACCESS_KEY_ID", s3.accessKeyId], ["S3_SECRET_ACCESS_KEY", s3.secretAccessKey]].filter(([, value]) => !value).map(([name]) => name);
if (s3Missing.length && s3Missing.length < 4) console.warn(`S3 media is off: ${s3Missing.join(", ")} not set.`);
const forceDisk = process.env.INCHAT_MEDIA === "disk";
const oldMediaStore = hosted && !forceDisk
  ? (!s3Missing.length && !(process.env.VERCEL || process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) ? null : await createBlobStore({ keepAlive }))
  : createDiskStore(uploadsDirectory);
const mediaStore = !s3Missing.length && !forceDisk ? await createS3Store({ ...s3, keepAlive, fallback: oldMediaStore }) : oldMediaStore;
// Polls answered before several answers were possible.
database.exec("INSERT OR IGNORE INTO poll_choices (message_id, user_id, option_index) SELECT message_id, user_id, option_index FROM poll_votes");
const renditions = createRenditions({ database, mediaStore });
const photos = createPhotoCopies({ database, mediaStore, keepAlive });
const groups = createGroups({ database, enabled: process.env.INCHAT_GROUPS === "1" });
const features = createFeatures({ database, mediaStore });
const gifs = createGifs();
const account = createAccount({ database, keepAlive });
// Without the sign-in check anyone could say they are that account, so there is no admin then.
const admin = createAdmin({ database, email: supabaseAuth ? process.env.INCHAT_ADMIN_EMAIL : "" });
const devices = createDevices({ database });
const limits = createLimits({ database });
const app = express();
// Behind Caddy (docker-compose.yml) the real address of a visitor is in X-Forwarded-For.
if (process.env.INCHAT_TRUST_PROXY) app.set("trust proxy", 1);
const httpServer = createServer(app);
const lanHost = process.env.INCHAT_LAN_HOST?.trim();
if (lanHost) {
  const octets = lanHost.split(".").map(Number);
  const isPrivateIpv4 = octets.length === 4
    && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255)
    && (octets[0] === 10
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
      || (octets[0] === 192 && octets[1] === 168));
  if (!isPrivateIpv4) throw new Error("INCHAT_LAN_HOST must be a private IPv4 address.");
}
const allowedOrigins = new Set([
  "http://localhost:3001",
  "http://localhost:3002",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:3002",
]);
if (lanHost) allowedOrigins.add(`http://${lanHost}:3001`);
const realtime = hosted
  ? createHostedRealtime({ database, supabaseUrl, supabaseKey: supabasePublishableKey, secret: process.env.INCHAT_REALTIME_SECRET || databaseUrl, keepAlive })
  : null;
if (hosted) database.exec("SELECT pg_advisory_unlock(823100)");
const io = realtime?.io ?? new Server(httpServer, {
  // This demo has no credentialed browser session; reflect the requesting origin so the
  // same service works behind the Webdev preview proxy and its published HTTPS origin.
  cors: { origin: true },
});
const activeSockets = new Map();
const activeCalls = realtime?.calls ?? new Map();
const ringTimeoutMs = 90_000;

// Who is online: open sockets locally, recent heartbeats when hosted.
function onlineChecker(rows) {
  if (!realtime) return (userId) => (activeSockets.get(userId)?.size ?? 0) > 0;
  // `rows`: who is online, when the caller has read it already (realtime.onlineQuery).
  const online = new Set(rows ? rows.map((row) => row.id) : realtime.onlineUserIds());
  return (userId) => online.has(userId);
}

app.use(express.json({ limit: "1mb" }));
// Without a body Express leaves it undefined; the routes check what is in it and answer 400 themselves.
app.use((request, _response, next) => { request.body ??= {}; next(); });
app.use((request, response, next) => {
  const origin = request.get("origin");
  if (origin && allowedOrigins.has(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-User-Id, X-File-Name, X-Media-Width, X-Media-Height");
  if (request.method === "OPTIONS") return response.sendStatus(204);
  next();
});

// With a far-away database, most of a slow request is waiting for it. Server-Timing says how many statements a request
// sent and how long the thread waited (the Network tab shows it). Requests that overlap while one awaits make it a rough figure.
if (database.stats) {
  app.use("/api", (_request, response, next) => {
    const before = database.stats();
    const writeHead = response.writeHead;
    response.writeHead = function (...args) {
      const after = database.stats();
      if (!this.headersSent) this.setHeader("Server-Timing", `db;dur=${Math.round(after.waitedMs - before.waitedMs)};desc="${after.statements - before.statements} statements"`);
      return writeHead.apply(this, args);
    };
    next();
  });
}

const userById = database.prepare("SELECT id, email, name, created_at AS createdAt FROM users WHERE id = ?");
const sessionCookieName = "inchat_session";
const sessionCookieMaxAgeSeconds = 3300;
const sessionCookieOptions = `Path=/; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
const apiErrors = { signIn: "Sign in to continue." };
function getSessionCookie(request) {
  const cookies = request.get("cookie") ?? "";
  const prefix = `${sessionCookieName}=`;
  const entry = cookies.split(";").map((value) => value.trim()).find((value) => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : "";
}
function setSessionCookie(response, token) {
  response.setHeader("Set-Cookie", `${sessionCookieName}=${token}; ${sessionCookieOptions}; Max-Age=${sessionCookieMaxAgeSeconds}`);
}
function clearSessionCookie(response) {
  response.setHeader("Set-Cookie", `${sessionCookieName}=; ${sessionCookieOptions}; Max-Age=0`);
}
function tokenClaims(token) {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/** Who a Supabase sign-in is for, or null when it does not count: an email must be confirmed. A person with only a
    confirmed phone number is kept under that number written as an address (see phoneEmailDomain), so that one account
    key, the email, serves both. The address of a real email can never end like that. */
function signedInPerson(person) {
  if (!person) return null;
  if (person.email) return person.email_confirmed_at && !person.email.toLowerCase().endsWith(phoneEmailDomain) ? person : null;
  const digits = String(person.phone ?? "").replace(/\D/g, "");
  if (!person.phone_confirmed_at || digits.length < 8 || digits.length > 15) return null;
  return { ...person, email: `${digits}${phoneEmailDomain}`, email_confirmed_at: person.phone_confirmed_at, viaPhone: true };
}

// Asking Supabase about the same sign-in again for every request is slow, so an answer is kept for a moment.
const checkedTokens = new Map();
const tokenCacheMs = 20_000;
const authAskMs = 5_000;
/** Supabase could not say whether a sign-in is good: it was out of reach, too slow, or busy. That is not the person's fault. */
class AuthUnavailable extends Error {
  constructor(cause) {
    super("Supabase could not check the sign-in.", { cause });
  }
}
/** Supabase answered, and the sign-in is no good: a refusal in the 4xx range. Busy (429), slow (408) and broken (5xx) are not. */
const refusedToken = (error) => {
  const status = Number(error?.status);
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
};
function within(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error("Supabase did not answer in time."), { late: true })), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
/** The person behind a Supabase sign-in, or null when the sign-in is not valid. Throws AuthUnavailable when Supabase cannot say:
    a good sign-in must never be turned away because of a slow moment, so that is asked once more before giving up. */
async function supabaseUser(token) {
  if (devices.isOwnToken(token)) return devices.personOf(token);
  const key = createHash("sha256").update(token).digest("base64url");
  const known = checkedTokens.get(key);
  if (known && known.until > Date.now()) return known.user;
  let failure;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 200));
    let answer;
    try {
      answer = await within(supabaseAuth.auth.getUser(token), authAskMs);
    } catch (error) {
      failure = error;
      // Too slow once is too slow twice: do not make the person wait for a second try.
      if (error?.late) break;
      continue;
    }
    if (answer.error && !refusedToken(answer.error)) {
      failure = answer.error;
      continue;
    }
    const user = answer.error ? null : signedInPerson(answer.data.user);
    if (checkedTokens.size > 500) checkedTokens.clear();
    if (user) checkedTokens.set(key, { user, until: Date.now() + tokenCacheMs });
    else checkedTokens.delete(key);
    return user;
  }
  throw new AuthUnavailable(failure);
}
/** What an account that the admin stopped hears, whatever it asks for. */
const stoppedAnswer = { error: "This account was stopped by INChat.", code: "stopped" };
const accountByEmail = database.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE");
// Everything the check on each request needs about the account, its second step and this sign-in, in one statement:
// with a far-away database it is one round trip where three in a row took three.
const requestContext = database.prepare(`
  SELECT users.id AS id, two_factor.user_id AS factorUser, two_factor.secret AS secret, two_factor.pending_secret AS pendingSecret,
    two_factor.enabled_at AS enabledAt, two_factor.last_step AS lastStep, two_factor.failures AS failures, two_factor.locked_until AS lockedUntil,
    two_factor.code_salt AS codeSalt, two_factor.skipped_factors AS skippedFactors, two_factor.recovery_at AS recoveryAt,
    sign_ins.id AS signInId, sign_ins.seen_at AS seenAt, sign_ins.ended_at AS endedAt, sign_ins.confirmed AS confirmed, sign_ins.calls AS calls,
    stopped_accounts.created_at AS stoppedAt
  FROM users
  LEFT JOIN stopped_accounts ON stopped_accounts.user_id = users.id
  LEFT JOIN two_factor ON two_factor.user_id = users.id
  LEFT JOIN sign_ins ON sign_ins.user_id = users.id AND sign_ins.session_id = ?
  WHERE users.email = ? COLLATE NOCASE
`);
const openPaths = new Set(["/health", "/push/decline", "/push/reply", "/push/read"]);
/** When the person last proved who they are, as their sign-in says (milliseconds). */
function signedInAt(claims) {
  const times = (Array.isArray(claims?.amr) ? claims.amr : []).map((step) => Number(step?.timestamp)).filter(Number.isFinite);
  return times.length ? Math.max(...times) * 1000 : 0;
}
/** True when this sign-in began with a link sent to the person's own email address. */
const cameByEmail = (claims, authUser) => !authUser?.viaPhone && (Array.isArray(claims?.amr) ? claims.amr : []).some((step) => ["otp", "recovery", "magiclink"].includes(step?.method));
/** True when they proved it in the last ten minutes: with this sign-in, or with another one sent along as proof. */
async function freshSignIn(request) {
  const isFresh = (token) => Date.now() - signedInAt(tokenClaims(token)) < 10 * 60_000;
  if (!supabaseAuth || isFresh(request.authenticatedAccessToken)) return true;
  const proof = request.body?.proof;
  if (typeof proof !== "string" || devices.isOwnToken(proof) || !isFresh(proof)) return false;
  return (await supabaseUser(proof))?.email?.toLowerCase() === request.authenticatedSupabaseUser.email.toLowerCase();
}

app.use("/api", async (request, response, next) => {
  if (openPaths.has(request.path) || devices.isOpenPath(request.path) || !supabaseAuth) return next();

  const authorization = request.get("authorization") ?? "";
  const bearerToken = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const isMediaRead = ["GET", "HEAD"].includes(request.method) && request.path.startsWith("/media/");
  const token = bearerToken || (isMediaRead ? getSessionCookie(request) : "");
  if (!token) return response.status(401).json({ error: apiErrors.signIn });

  let authUser;
  try {
    authUser = await supabaseUser(token);
    if (!authUser) return response.status(401).json({ error: "Your session is invalid or your email is not verified. Sign in again." });
  } catch (error) {
    console.error("Supabase access-token verification failed.", error);
    response.setHeader("Retry-After", "2");
    return response.status(503).json({ error: "Authentication is temporarily unavailable. Try again shortly." });
  }

  request.authenticatedSupabaseUser = authUser;
  request.authenticatedAccessToken = token;
  const sessionId = account.sessionKey(tokenClaims(token), token);
  const known = requestContext.get(sessionId, authUser.email);
  const localUser = known ? { id: known.id } : undefined;
  if (localUser) knownAccounts.set(localUser.id, Date.now() + accountMemoryMs);
  const factor = known?.factorUser ? known : null;
  const assured = account.assured({ userId: localUser?.id, authUser, claims: tokenClaims(token), token, cookieHeader: request.get("cookie"), factor });
  // A new password can be chosen with an emailed link, before any second step and without becoming a device.
  if (localUser && request.method === "POST" && request.path === "/devices/password" && (assured || cameByEmail(tokenClaims(token), authUser))) {
    if (devices.isEnded(localUser.id, sessionId)) return response.status(401).json({ error: "You were signed out on this device.", code: "signed_out" });
    request.newPassword = { userId: localUser.id, sessionId };
    return next();
  }
  if (!assured) {
    if (localUser && request.method === "POST" && ["/two-factor/verify", "/two-factor/recovery", "/two-factor/passkey/options", "/two-factor/passkey/verify"].includes(request.path)) {
      request.unverifiedUserId = localUser.id;
      return next();
    }
    return response.status(403).json({ error: "Enter your two-factor code to continue.", code: "mfa_required", method: account.secondStep(localUser?.id, authUser, factor) });
  }
  if (known?.stoppedAt) return response.status(403).json(stoppedAnswer);
  const device = localUser && devices.use(localUser.id, sessionId, request, signedInAt(tokenClaims(token)),
    known.signInId ? { id: known.signInId, seenAt: known.seenAt, endedAt: known.endedAt, confirmed: known.confirmed, calls: known.calls } : null);
  if (device === null) {
    clearSessionCookie(response);
    return response.status(401).json({ error: "You were signed out on this device.", code: "signed_out" });
  }
  request.deviceId = device?.id;
  setSessionCookie(response, token);
  if (request.path === "/login") return next();
  if (!localUser) return response.status(401).json({ error: "Sign in again to finish setting up your account." });
  request.authenticatedLocalUserId = localUser.id;

  const actorIds = [
    request.body?.userId,
    request.body?.senderId,
    request.body?.followerId,
    request.body?.authorId,
    request.body?.ownerId,
    request.body?.callerId,
    request.query.userId,
    request.get("X-User-Id"),
  ].filter((value) => typeof value === "string" && value.length > 0);
  if (actorIds.some((actorId) => actorId !== localUser.id)) {
    return response.status(403).json({ error: "You cannot act on another account." });
  }
  next();
});
app.use("/api", limits);
/** Who gets a new photo, name or rule at once: the person and those who share a chat with them. Others see it when their page next loads. */
const audienceOf = (userId) => [userId, ...peopleNear(userId)];
const e2ee = createE2ee({ database });
devices.onEnd((userId, deviceId) => e2ee.forgetDevice(userId, deviceId));
// Nothing readable goes into an encrypted chat any more, whichever way an older app tries (server/e2ee.mjs).
app.use("/api", (request, response, next) => {
  if (e2ee.state() === "off" || !["POST", "PUT", "PATCH"].includes(request.method)) return next();
  const refuse = (first, second) => {
    if (!first || !second || !e2ee.isSealed(first, second)) return next();
    response.status(409).json(e2ee.updateApp);
  };
  const actorId = request.authenticatedLocalUserId ?? request.body?.userId ?? request.body?.senderId ?? "";
  const { path, body, method } = request;
  if (method === "POST" && path === "/messages" && body?.kind !== "encrypted") return refuse(actorId, body?.recipientId);
  if (method === "POST" && path === "/location-shares") return refuse(actorId, body?.recipientId);
  if (method === "POST" && /^\/messages\/\d+\/forward$/.test(path)) return refuse(actorId, body?.recipientId);
  const [, id] = /^\/messages\/(\d+)(?:\/(?:reaction|pin|adult))?$/.exec(path) ?? /^\/(?:polls|events)\/(\d+)\/(?:votes|rsvp)$/.exec(path) ?? [];
  if (id) {
    const message = database.prepare("SELECT sender_id AS senderId, recipient_id AS recipientId, content_type AS kind FROM messages WHERE id = ?").get(Number(id));
    // A sealed message stays sealed, also after its chat was turned off.
    if (message?.kind === "encrypted") return response.status(409).json(e2ee.updateApp);
    return refuse(message?.senderId, message?.recipientId);
  }
  if (method === "PATCH" && path.startsWith("/location-shares")) {
    const share = database.prepare("SELECT sender_id AS senderId, recipient_id AS recipientId FROM live_location_shares WHERE id = ?").get(path.split("/")[2] ?? body?.shareId ?? body?.id ?? "");
    return refuse(share?.senderId, share?.recipientId);
  }
  next();
});
// Where only the admins of a group write, or send photos and files, that holds for every way into it.
app.use("/api", (request, response, next) => {
  const { path, body, method } = request;
  const [, id, action] = /^\/messages\/(\d+)(\/forward|\/sealed)?$/.exec(path) ?? [];
  const isNew = method === "POST" && (["/messages", "/location-shares", "/scheduled"].includes(path) || action === "/forward");
  if (!isNew && !(id && (method === "PATCH" || method === "PUT"))) return next();
  const userId = request.authenticatedLocalUserId ?? body?.userId ?? body?.senderId ?? "";
  const row = id ? database.prepare("SELECT recipient_id AS recipientId, metadata_json AS payloadJson FROM messages WHERE id = ?").get(Number(id)) : null;
  const files = id ? parseJson(row?.payloadJson, {}).mediaIds : body?.mediaIds ?? body?.payload?.mediaIds;
  const refused = groups.refusal(userId, isNew ? body?.recipientId : row?.recipientId, isNew && (body?.kind === "media" || files?.length > 0));
  if (refused) return response.status(403).json(refused);
  next();
});
const { findMessage } = features.register({ app, authEnabled: Boolean(supabaseAuth), isConnected: (a, b) => isConnected(a, b), emitUserChange: (...args) => emitUserChange(...args), audienceOf });
e2ee.register({
  app,
  emitTo: (userId, event, data) => io.to(`user:${userId}`).emit(event, data),
  connections: (userId) => peopleNear(userId),
  chatGroups: groups,
  canTalk: (a, b) => isConnected(a, b),
  findMessage,
  emitUserChange: (...args) => emitUserChange(...args),
  removeMedia: (...args) => removeMedia(...args),
  saveMessage: (...args) => saveMessage(...args),
});
const deleting = createDeleting({
  database,
  groups,
  emitUserChange: (...args) => emitUserChange(...args),
  emitToChat: (...args) => emitToChat(...args),
  cleanupMedia: (...args) => cleanupMediaIfUnreferenced(...args),
});
const { hideConversation, dropHiddenCalls } = deleting;
const stickers = createStickers({ database, mediaById: (...args) => mediaById(...args), emitUserChange: (...args) => emitUserChange(...args), cleanupMedia: (...args) => cleanupMediaIfUnreferenced(...args) });
account.register({
  app,
  authEnabled: Boolean(supabaseAuth),
  emitUserChange: (...args) => emitUserChange(...args),
  claimsOf: (token) => tokenClaims(token),
  freshSignIn,
  audienceOf,
  allows: features.allows,
  declineCall: (callId, userId) => {
    const call = activeCalls.get(callId);
    if (call?.recipientId === userId && call.status === "ringing") finishCall(callId, "declined");
  },
});
app.locals.dropMedia = (mediaId, ownerId) => cleanupMediaIfUnreferenced(mediaId, ownerId);
app.locals.pushMessage = (message) => pushMessage(message);
groups.register({ app, authEnabled: Boolean(supabaseAuth), emitUserChange: (...args) => emitUserChange(...args), hideConversation, allows: features.allows });
gifs.register({ app, authEnabled: Boolean(supabaseAuth) });
createLinkCheck().register({ app, authEnabled: Boolean(supabaseAuth) });
createPlaces({ database, avatarOwner: account.avatarOwner, isMember: groups.isMember }).register({ app, authEnabled: Boolean(supabaseAuth) });
const automation = createAutomation({ database, isGroup: (id) => Boolean(groups.groupOf(id)) });
const once = createOnce({ database, isConnected: (a, b) => isConnected(a, b), audience: groups.audience, emitUserChange: (...args) => emitUserChange(...args) });
once.register({ app, authEnabled: Boolean(supabaseAuth) });
const scheduled = createScheduled({
  database,
  isValidUser: (id) => isValidUser(id),
  isGroup: (id) => Boolean(groups.groupOf(id)),
  isConnected: (a, b) => isConnected(a, b) && !groups.refusal(a, b),
  emitUserChange: (...args) => emitUserChange(...args),
  deliver: (message) => sentAlready(message.senderId, message.clientId) ?? saveMessage({ kind: "text", payload: {}, ...message }),
  isSealed: e2ee.isSealed,
  peopleMark: e2ee.peopleMark,
  sealedEvent,
});
scheduled.register({ app, authEnabled: Boolean(supabaseAuth) });
/** Sends the scheduled messages that are due: called by the queue (api/scheduled-send.mjs). */
app.locals.runScheduled = () => scheduled.runDue();
automation.register({ app, authEnabled: Boolean(supabaseAuth), emitUserChange: (...args) => emitUserChange(...args) });
devices.register({
  app,
  emit: (userId, event, data) => io.to(`user:${userId}`).emit(event, data),
  notify: account.notify,
  trust: (userId, token) => account.markVerified(userId, account.sessionKey(null, token)),
  // A device that was signed out hears nothing more, whatever its page does.
  shutOut: (userId, ids) => {
    realtime?.changeTopic(userId);
    for (const socket of io.sockets?.sockets?.values() ?? []) if (ids.includes(socket.data.deviceId)) setTimeout(() => socket.disconnect(true), 400);
  },
});
/** They may write to each other. */
function isConnected(firstId, secondId) {
  return groups.canTalk(firstId, secondId);
}
/** Everyone this person is connected with, so their new stories and notes show up at once. */
function connectionsOf(userId) {
  return database.prepare(`
    SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS id
    FROM connections WHERE user_a_id = ? OR user_b_id = ?
  `).all(userId, userId, userId).map((row) => row.id);
}

// The people who share a chat with someone: their connections, those the admin wrote to, and the members of their groups.
const nearSql = `
  SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END AS id FROM connections WHERE user_a_id = ? OR user_b_id = ?
  UNION SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END FROM admin_chats WHERE user_a_id = ? OR user_b_id = ?
  UNION SELECT theirs.user_id FROM group_members AS mine JOIN group_members AS theirs ON theirs.group_id = mine.group_id
    WHERE mine.user_id = ? AND theirs.user_id != ?${groups.enabled ? "" : " AND 1 = 0"}
`;
const nearValues = (userId) => Array(8).fill(userId);
function peopleNear(userId) {
  return database.prepare(nearSql).all(...nearValues(userId)).map((row) => row.id);
}

/** Someone came or went: only the people near them who are here now have a use for that. */
function announcePresence(userId) {
  const isOnline = onlineChecker();
  for (const id of peopleNear(userId).filter(isOnline)) io.to(`user:${id}`).emit("presence:changed");
}
function emitConnectionChanged(userIds) {
  for (const userId of userIds) io.to(`user:${userId}`).emit("data:changed", { type: "connection" });
}
const palette = [
  ["#e2f3e8", "#159b62"],
  ["#fcece8", "#d87963"],
  ["#edf0ff", "#6975c9"],
  ["#fff3d9", "#b58a2d"],
  ["#e8eef5", "#59738d"],
];

function avatarColors(name) {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

function initials(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

// Clients that do not format createdAt themselves show this text as it is, so it is in India's time: a host's own zone is UTC.
const displayZone = "Asia/Kolkata";
const dayText = new Intl.DateTimeFormat("en-CA", { timeZone: displayZone, year: "numeric", month: "2-digit", day: "2-digit" });
const clockText = new Intl.DateTimeFormat("en", { timeZone: displayZone, hour: "numeric", minute: "2-digit" });
const dateText = new Intl.DateTimeFormat("en", { timeZone: displayZone, month: "short", day: "numeric" });

function displayTime(isoDate) {
  const date = new Date(isoDate);
  const day = dayText.format(date);
  if (day === dayText.format(Date.now())) return clockText.format(date);
  if (day === dayText.format(Date.now() - 86_400_000)) return "Yesterday";
  return dateText.format(date);
}

/** What this account holds. Only its own numbers: nobody is told how much the server keeps for everyone. */
function storageQuery(userId) {
  return [`
    SELECT (SELECT COALESCE(SUM(byte_size), 0) FROM media_files WHERE owner_id = ?) AS mediaBytes,
      (SELECT COUNT(*) FROM media_files WHERE owner_id = ?) AS mediaFiles,
      (SELECT COUNT(*) FROM messages WHERE (sender_id = ? OR recipient_id = ? OR recipient_id IN (${groups.mineSql}))
        AND NOT EXISTS (SELECT 1 FROM hidden_messages WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id)) AS messages,
      (SELECT COUNT(*) FROM calls WHERE (caller_id = ? OR recipient_id = ?)
        AND NOT EXISTS (SELECT 1 FROM hidden_calls WHERE hidden_calls.user_id = ? AND hidden_calls.call_id = calls.id)) AS calls,
      (SELECT COUNT(*) FROM connections WHERE user_a_id = ? OR user_b_id = ?) AS connections,
      (SELECT COUNT(*) FROM connection_requests WHERE status = 'pending' AND recipient_id = ?) AS pendingRequests,
      (SELECT COUNT(*) FROM posts WHERE kind = 'post' AND author_id = ?) AS posts,
      (SELECT COUNT(*) FROM posts WHERE kind = 'reel' AND author_id = ?) AS reels,
      (SELECT COUNT(*) FROM stories WHERE author_id = ?) AS stories,
      (SELECT COUNT(*) FROM notes WHERE author_id = ?) AS notes
  `, Array(16).fill(userId)];
}
function getStorageInfo(userId) {
  const [sql, values] = storageQuery(userId);
  return database.prepare(sql).get(...values);
}

function emitUserChange(userIds, type, extra = {}) {
  for (const userId of new Set(userIds.filter(Boolean).flatMap(groups.audience))) {
    io.to(`user:${userId}`).emit("data:changed", { type, ...extra });
  }
}

/** Sends an event to the person a chat is with, or to everyone in a group. */
function emitToChat(chatId, event, data) {
  for (const userId of groups.audience(chatId)) io.to(`user:${userId}`).emit(event, data);
}

// Whether an account exists is asked in nearly every request and almost never changes: a yes is kept for a few seconds,
// and deleting the account forgets it at once. Each question that reaches the database costs a round trip.
const knownAccounts = new Map();
const accountMemoryMs = 10_000;
function isValidUser(userId) {
  if (typeof userId !== "string") return false;
  if ((knownAccounts.get(userId) ?? 0) > Date.now()) return true;
  if (!userById.get(userId)) return false;
  if (knownAccounts.size > 5000) knownAccounts.clear();
  knownAccounts.set(userId, Date.now() + accountMemoryMs);
  return true;
}

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeChatTheme(value) {
  if (typeof value === "string") return Object.hasOwn(legacyChatThemes, value) ? legacyChatThemes[value] : null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { bubble, wallpaper, blur, motion, ...rest } = value;
  if (Object.keys(rest).length || [blur, motion].some((choice) => choice !== undefined && typeof choice !== "boolean")) return null;
  if (typeof bubble !== "string" || typeof wallpaper !== "string") return null;
  if (!validBubbleThemes.has(bubble) && !ownTheme.test(bubble)) return null;
  if (!validWallpaperThemes.has(wallpaper) && !ownWallpaper.test(wallpaper)) return null;
  return { bubble, wallpaper, ...(blur && { blur }), ...(motion && { motion }) };
}

function storedChatTheme(value) {
  return normalizeChatTheme(value) ?? defaultChatTheme;
}

function cleanExpiredEphemeral() {
  const { expiredStories, expiredMessages } = readRound(expiryStatements(new Date().toISOString()));
  for (const story of expiredStories) if (story.mediaId) cleanupMediaIfUnreferenced(story.mediaId, story.authorId);
  dropExpiredMessages(expiredMessages);
}

/** What goes with disappearing messages that have just run out: their files, and their place in open chats. */
function dropExpiredMessages(messages) {
  for (const message of messages) {
    for (const mediaId of parseJson(message.payloadJson, {})?.mediaIds ?? []) {
      // The file of a forwarded message belongs to whoever sent it first.
      const media = database.prepare("SELECT owner_id AS ownerId FROM media_files WHERE id = ?").get(mediaId);
      if (media) cleanupMediaIfUnreferenced(mediaId, media.ownerId);
    }
    emitUserChange([message.senderId, message.recipientId], "message", { messageId: message.id });
  }
}

function remindPeople() {
  for (const reminder of account.dueReminders()) {
    const minutes = Math.round((Date.parse(reminder.startsAt) - Date.now()) / 60_000);
    const when = minutes >= 1440 ? "tomorrow" : minutes >= 60 ? `in ${Math.round(minutes / 60)} h` : minutes > 0 ? `in ${minutes} min` : "now";
    const row = database.prepare("SELECT sender_id AS senderId, recipient_id AS recipientId FROM messages WHERE id = ?").get(reminder.messageId);
    if (!row) continue;
    const chatId = groups.groupOf(row.recipientId) ? row.recipientId : row.senderId === reminder.userId ? row.recipientId : row.senderId;
    io.to(`user:${reminder.userId}`).emit("event:reminder", { title: reminder.title, when, chatId });
    account.notify(reminder.userId, "events", { title: reminder.title, body: `Starts ${when}`, tag: `event-${reminder.messageId}`, url: `/?chat=${encodeURIComponent(chatId)}` }, { ttl: 3600, urgent: true });
  }
}

function expireEphemeral() {
  const now = new Date().toISOString();
  const expiredShares = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId
    FROM live_location_shares WHERE expires_at <= ? AND revoked_at IS NULL
  `).all(now);
  try {
    remindPeople();
    cleanExpiredEphemeral();
    e2ee.tidy();
    for (const photo of once.finished()) removeMedia(photo.id, photo.ownerId);
    for (const share of expiredShares) {
      emitToChat(share.recipientId, "location:expired", { id: share.id, senderId: share.senderId });
      emitUserChange([share.senderId, share.recipientId], "location-share", { shareId: share.id });
    }
  } catch (error) {
    console.error("Ephemeral data cleanup failed:", error);
  }
}
// A server that keeps running tidies for itself, hosted or not; on Vercel the pages that check in do it (hostedHousekeeping).
if (!process.env.VERCEL) setInterval(expireEphemeral, 60_000).unref();
function sendScheduled() {
  try { scheduled.runDue(); } catch (error) { console.error("Scheduled messages could not be sent; they are tried again:", error); }
}
// A server that keeps running looks for itself; on Vercel a queue and the pages that check in do it.
if (!process.env.VERCEL) setInterval(sendScheduled, hosted ? 15_000 : 2_000).unref();

const allowedMediaTypes = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["video/mp4", ".mp4"],
  ["video/webm", ".webm"],
  ["audio/webm", ".webm"],
  ["audio/mpeg", ".mp3"],
  ["audio/ogg", ".ogg"],
  ["audio/mp4", ".m4a"],
  ["audio/wav", ".wav"],
  ["video/quicktime", ".mov"],
  ["application/pdf", ".pdf"],
  ["application/zip", ".zip"],
  ["application/msword", ".doc"],
  ["application/vnd.ms-excel", ".xls"],
  ["application/vnd.ms-powerpoint", ".ppt"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"],
  ["text/plain", ".txt"],
  ["text/csv", ".csv"],
]);
/** A file that was sealed on a device: bytes that nobody here can read, under a name that says nothing. */
const sealedType = "application/octet-stream";
if (e2ee.state() !== "off") allowedMediaTypes.set(sealedType, ".bin");
// Shown inside INChat; every other kind of file is only ever downloaded.
const inlineMedia = /^(image|video|audio)\/|^application\/pdf$/;
const maximumUploadBytes = 25 * 1024 * 1024;
// Direct browser-to-storage uploads skip the server body limit, so they can be bigger.
// They go up in parts that retry on their own. 100 MB is the most; MAX_UPLOAD_MB can only lower it, to 25 MB at the least.
const maximumDirectUploadBytes = Math.min(100, Math.max(25, Number(process.env.MAX_UPLOAD_MB) || 100)) * 1024 * 1024;
// Above this size, hosted uploads and downloads go straight between the browser and Blob storage.
const largeFileBytes = 4 * 1024 * 1024;

function mediaSignatureMatches(mimeType, bytes) {
  const startsWith = (...values) => values.every((value, index) => bytes[index] === value);
  if (mimeType === sealedType) return true;
  if (mimeType === "image/jpeg") return startsWith(0xff, 0xd8, 0xff);
  if (mimeType === "image/png") return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (mimeType === "image/webp") return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (mimeType === "image/gif") return ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
  if (mimeType === "video/mp4" || mimeType === "audio/mp4") return bytes.toString("ascii", 4, 8) === "ftyp";
  if (mimeType === "video/webm" || mimeType === "audio/webm") return startsWith(0x1a, 0x45, 0xdf, 0xa3);
  if (mimeType === "audio/mpeg") return bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (mimeType === "audio/ogg") return bytes.toString("ascii", 0, 4) === "OggS";
  if (mimeType === "audio/wav") return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE";
  if (mimeType === "application/pdf") return bytes.toString("ascii", 0, 5) === "%PDF-";
  if (mimeType === "video/quicktime") return ["ftyp", "moov", "mdat", "wide", "free"].includes(bytes.toString("ascii", 4, 8));
  if (mimeType === "application/zip" || mimeType.includes("openxmlformats")) return startsWith(0x50, 0x4b);
  if (mimeType === "application/msword" || mimeType.startsWith("application/vnd.ms-")) return startsWith(0xd0, 0xcf, 0x11, 0xe0);
  if (mimeType.startsWith("text/")) return !bytes.subarray(0, 4096).includes(0);
  return false;
}

function removeMedia(mediaId, ownerId) {
  const media = database.prepare("SELECT storage_name FROM media_files WHERE id = ? AND owner_id = ?").get(mediaId, ownerId);
  if (!media) return false;
  mediaStore.remove(media.storage_name);
  renditions.forget(mediaId);
  photos.forget(mediaId);
  database.prepare("DELETE FROM media_files WHERE id = ? AND owner_id = ?").run(mediaId, ownerId);
  return true;
}

/** Whether a photo hangs as a wallpaper: in anybody's chats, or in this person's. */
function wearsPhoto(wallpaper, userId) {
  const named = `%"${wallpaper}"%`;
  if (userId) return Boolean(database.prepare("SELECT 1 FROM chat_preferences WHERE user_id = ? AND theme_json LIKE ?").get(userId, named));
  return Boolean(database.prepare("SELECT 1 FROM chat_preferences WHERE theme_json LIKE ? UNION SELECT 1 FROM user_prefs WHERE prefs_json LIKE ?").get(named, named));
}

function mediaIsReferenced(mediaId) {
  if (database.prepare("SELECT 1 FROM posts WHERE media_id = ? UNION SELECT 1 FROM post_media WHERE media_id = ? UNION SELECT 1 FROM stories WHERE media_id = ?").get(mediaId, mediaId, mediaId) || Boolean(account.avatarOwner(mediaId))) return true;
  if (wearsPhoto(`photo-${mediaId}`)) return true;
  if (stickers.keeps(mediaId)) return true;
  // The id is in quotes in the stored text, so the database finds the few messages that can hold it.
  return database.prepare("SELECT metadata_json FROM messages WHERE metadata_json LIKE ?").all(`%"${mediaId}"%`)
    .some((row) => (parseJson(row.metadata_json, {}).mediaIds ?? []).includes(mediaId));
}

function cleanupMediaIfUnreferenced(mediaId, ownerId) {
  if (!mediaIsReferenced(mediaId)) removeMedia(mediaId, ownerId);
}

function publicMedia(media, viewerId = media.owner_id) {
  return {
    id: media.id,
    url: `/api/media/${encodeURIComponent(media.id)}?userId=${encodeURIComponent(viewerId)}`,
    name: media.original_name,
    mimeType: media.mime_type,
    sizeBytes: media.byte_size,
    ...(media.width ? { width: Number(media.width), height: Number(media.height) } : {}),
    // The copies of this video that are ready: 0 is a still picture, 240, 480 and 720 are lighter videos (?h=).
    ...(Number(media.copies) ? { copies: [0, 240, 480, 720].filter((_, place) => Number(media.copies) & 1 << place) } : {}),
  };
}

/** A private account's posts are only for its connections and accepted followers. A block hides the posts of both from each other. */
function canSeePosts(authorId, viewerId, privacy = authorId === viewerId ? null : features.privacyOf(authorId)) {
  if (authorId !== viewerId && features.blockBetween(authorId, viewerId)) return false;
  return authorId === viewerId || !privacy.privateAccount || groups.areFriends(authorId, viewerId)
    || Boolean(database.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'accepted'").get(viewerId, authorId));
}
function canSeePost(postId, viewerId) {
  const post = database.prepare("SELECT author_id AS authorId FROM posts WHERE id = ?").get(postId);
  return Boolean(post) && canSeePosts(post.authorId, viewerId);
}

// While one answer full of chats and posts is put together, the rows it needs are read once, up front.
let prepared = null;
function rowsFor(sql, ids) {
  const rows = [];
  for (let at = 0; at < ids.length; at += 400) {
    const part = ids.slice(at, at + 400);
    rows.push(...database.prepare(sql.replace("(?)", `(${part.map(() => "?").join(", ")})`)).all(...part));
  }
  return rows;
}
// "copies" has a bit for each copy that is lighter than the original: 1 still picture, 2 for 240, 4 for 480, 8 for 720.
const mediaColumns = `SELECT media_files.*, (SELECT SUM(CASE media_sizes.height WHEN 0 THEN 1 WHEN 240 THEN 2 WHEN 480 THEN 4 WHEN 720 THEN 8 ELSE 0 END) FROM media_sizes
  WHERE media_sizes.media_id = media_files.id AND media_sizes.byte_size < media_files.byte_size) AS copies FROM media_files`;
function mediaById(mediaId, viewerId) {
  const media = prepared?.media.get(mediaId) ?? database.prepare(`${mediaColumns} WHERE id = ?`).get(mediaId);
  return media ? publicMedia(media, viewerId) : null;
}
const mediaSql = `${mediaColumns} WHERE id IN (?)`;
const sharedPostQuery = "SELECT posts.id, posts.kind, posts.body AS caption, posts.media_id AS mediaId, posts.author_id AS authorId, users.name AS authorName FROM posts JOIN users ON users.id = posts.author_id WHERE posts.id IN (?)";
const shareQuery = "SELECT id, sender_id AS senderId, recipient_id AS recipientId, latitude, longitude, accuracy, expires_at AS expiresAt, revoked_at AS revokedAt FROM live_location_shares WHERE id IN (?)";
const choiceQuery = "SELECT message_id AS messageId, option_index AS optionIndex, user_id AS userId, users.name FROM poll_choices JOIN users ON users.id = poll_choices.user_id WHERE message_id IN (?)";
const rsvpQuery = "SELECT message_id AS messageId, status, user_id AS userId, users.name FROM event_rsvps JOIN users ON users.id = event_rsvps.user_id WHERE message_id IN (?)";
/**
 * Reads what one page of messages points to (files, votes, replies, shared posts, places, and who may see what) in two
 * rounds, so that putting the page together takes no more statements, however many messages it has. End with closePage().
 */
function openPage(viewerId, messageRows) {
  const parsed = messageRows.map((message) => ({ message, payload: parseJson(message.payloadJson, {}) ?? {} }));
  const uniqueIds = (ids) => [...new Set(ids.filter((id) => typeof id === "string" && id))];
  const ofKind = (kind) => messageRows.filter((message) => message.kind === kind).map((message) => message.id);
  const first = readRound({
    ...features.boxQueries(viewerId),
    ...features.messageQueries(messageRows.map((message) => message.id)),
    media: chunked(mediaSql, uniqueIds(parsed.flatMap(({ payload }) => Array.isArray(payload.mediaIds) ? payload.mediaIds : []))),
    choices: chunked(choiceQuery, ofKind("poll")),
    rsvps: chunked(rsvpQuery, ofKind("event")),
    posts: chunked(sharedPostQuery, uniqueIds(parsed.filter(({ message }) => message.kind === "feed").map(({ payload }) => payload.postId))),
    shares: chunked(shareQuery, uniqueIds(parsed.filter(({ message }) => message.kind === "location").map(({ payload }) => payload.shareId))),
  });
  const known = new Set(first.media.map((row) => row.id));
  const second = readRound({
    ...features.replyQueries(first.boxMeta),
    media: chunked(mediaSql, uniqueIds(first.posts.map((post) => post.mediaId)).filter((id) => !known.has(id))),
  });
  prepared = {
    media: new Map([...first.media, ...second.media].map((row) => [row.id, row])),
    choices: first.choices,
    rsvps: first.rsvps,
    posts: new Map(first.posts.map((row) => [row.id, row])),
    shares: new Map(first.shares.map((row) => [row.id, row])),
  };
  features.openBox(viewerId, { ...first, boxReplies: second.boxReplies });
}
function closePage() {
  prepared = null;
  features.closeBox();
}

/** canSeePosts, asked once for each author while a page of messages is put together. */
function canSeeAuthor(authorId, viewerId) {
  if (!prepared) return canSeePosts(authorId, viewerId);
  prepared.authors ??= new Map();
  if (!prepared.authors.has(authorId)) prepared.authors.set(authorId, canSeePosts(authorId, viewerId));
  return prepared.authors.get(authorId);
}

/** What an app that knows nothing of encryption shows in the place of a sealed message. */
const updateNotice = "Update INChat";
function messagePayload(message, userId) {
  const payload = parseJson(message.payloadJson, {});
  if (message.kind === "encrypted") return { kind: "encrypted", sealed: payload.sealed ?? null, by: message.senderId ?? userId, files: payload.mediaIds ?? [] };
  if (message.kind === "media") {
    if (payload.once === true) return once.view(payload, (message.senderId ?? userId) === userId, userId);
    return {
      kind: "media",
      files: (payload.mediaIds ?? []).map((mediaId) => mediaById(mediaId, userId)).filter(Boolean),
      ...(typeof payload.transcript === "string" && payload.transcript ? { transcript: payload.transcript } : {}),
    };
  }
  if (message.kind === "feed") {
    const postId = typeof payload.postId === "string" ? payload.postId : "";
    const found = prepared?.posts ? prepared.posts.get(postId) : rowsFor(sharedPostQuery, [postId])[0];
    // Being in a chat does not open a post to someone its author keeps out.
    const post = found && canSeeAuthor(found.authorId, userId) ? found : null;
    return {
      kind: "feed",
      post: post ? {
        id: post.id,
        kind: post.kind,
        authorName: post.authorName,
        caption: post.caption,
        media: post.mediaId ? mediaById(post.mediaId, userId) : null,
      } : null,
    };
  }
  if (message.kind === "contact") {
    const contacts = payload.contacts ?? (payload.contact ? [payload.contact] : []);
    return { kind: "contact", contact: contacts[0] ?? null, contacts };
  }
  if (message.kind === "notice") return { kind: "notice", notice: payload.notice ?? "" };
  if (message.kind === "location" && payload.shareId) {
    const share = prepared?.shares ? prepared.shares.get(payload.shareId) : rowsFor(shareQuery, [payload.shareId])[0];
    // A share that has run out shows no place, even before the cleanup that clears it has run.
    const running = Boolean(share) && share.expiresAt > new Date().toISOString();
    return {
      kind: "location",
      latitude: running ? share.latitude ?? null : null,
      longitude: running ? share.longitude ?? null : null,
      accuracy: running ? share.accuracy ?? null : null,
      liveShareId: payload.shareId,
      expiresAt: share?.expiresAt ?? payload.expiresAt ?? null,
    };
  }
  if (message.kind === "location") {
    return {
      kind: "location",
      latitude: payload.latitude,
      longitude: payload.longitude,
      accuracy: payload.accuracy ?? null,
      label: payload.label ?? "",
    };
  }
  if (message.kind === "poll") {
    const choices = (prepared?.choices ?? rowsFor(choiceQuery, [message.id])).filter((choice) => choice.messageId === message.id);
    const options = (payload.options ?? []).map((option, index) => {
      const voters = choices.filter((choice) => choice.optionIndex === index);
      return {
        id: payload.optionIds?.[index] ?? String(index),
        text: typeof option === "string" ? option : option.text,
        votes: voters.length,
        selected: voters.some((voter) => voter.userId === userId),
        voters: voters.slice(0, 50).map((voter) => ({ id: voter.userId, name: voter.name })),
      };
    });
    return {
      kind: "poll",
      poll: {
        id: String(message.id),
        question: payload.question,
        options,
        multiple: payload.multiple === true,
        totalVotes: new Set(choices.map((choice) => choice.userId)).size,
        expiresAt: null,
      },
    };
  }
  if (message.kind === "event") {
    const rsvps = (prepared?.rsvps ?? rowsFor(rsvpQuery, [message.id])).filter((rsvp) => rsvp.messageId === message.id);
    const rsvpCount = rsvps.length;
    const rawRsvp = rsvps.find((rsvp) => rsvp.userId === userId)?.status;
    const peopleWho = (status) => rsvps.filter((rsvp) => rsvp.status === status).map((rsvp) => ({ id: rsvp.userId, name: rsvp.name }));
    return {
      kind: "event",
      event: {
        id: String(message.id),
        title: payload.title,
        startsAt: payload.startsAt,
        place: payload.place ?? payload.location ?? "",
        description: payload.description ?? "",
        endsAt: payload.endsAt ?? null,
        cover: payload.cover ?? "",
        coverMedia: payload.mediaIds?.[0] ? mediaById(payload.mediaIds[0], userId) : null,
        call: payload.call ?? "",
        guests: payload.guests === true,
        remindMinutes: payload.remindMinutes ?? 0,
        going: peopleWho("going"),
        maybe: peopleWho("maybe"),
        rsvpCount,
        myRsvp: rawRsvp === "going" ? "going" : rawRsvp === "maybe" ? "interested" : rawRsvp === "declined" ? "not_going" : null,
      },
    };
  }
  return { kind: message.kind ?? "text" };
}

function emitCallDataChanged(call) {
  for (const userId of [call.callerId, call.recipientId]) {
    io.to(`user:${userId}`).emit("data:changed", { type: "call" });
  }
}

function finishCall(callId, status) {
  const call = activeCalls.get(callId);
  if (!call) return;
  clearTimeout(call.timeout);
  const endedAt = new Date();
  const durationSeconds = call.acceptedAt ? Math.max(0, Math.floor((endedAt.getTime() - call.acceptedAt) / 1000)) : 0;
  database.prepare("UPDATE calls SET status = ?, ended_at = ?, duration_seconds = ? WHERE id = ?").run(
    status,
    endedAt.toISOString(),
    durationSeconds,
    call.databaseId,
  );
  activeCalls.delete(callId);
  if ((status === "missed" || status === "declined") && call.pushed) {
    account.notify(call.recipientId, "call", { title: status === "missed" ? "Missed call" : "Call declined", body: userById.get(call.callerId)?.name ?? "INChat", tag: `call-${call.id}`, url: "/?open=calls", ended: true }, { ttl: 3600, urgent: true });
  }
  const event = { callId, status, durationSeconds };
  for (const userId of [call.callerId, call.recipientId]) {
    io.to(`user:${userId}`).emit("call:ended", event);
  }
  emitCallDataChanged(call);
}

function deliverIncomingCall(call) {
  if (call.status !== "ringing" || !call.callerReady || call.incomingNotified) return;
  if (Date.now() >= call.deadlineAt) {
    finishCall(call.id, "missed");
    return;
  }
  const caller = userById.get(call.callerId);
  if (!caller) return;
  if (!call.pushed) {
    call.pushed = true;
    account.notify(call.recipientId, "call", {
      title: admin.isAdmin(caller.id) ? `${caller.name} (Admin)` : caller.name,
      body: call.kind === "video" ? "Incoming video call" : "Incoming voice call",
      tag: `call-${call.id}`,
      url: `/?call=${call.id}`,
      callId: call.id,
      userId: call.recipientId,
      token: account.declineToken(call.id, call.recipientId),
    }, { ttl: 60, urgent: true });
  }
  // Hosted: publish anyway; the account gets it if its page is connected, and again when it checks in.
  if (!realtime && !(activeSockets.get(call.recipientId)?.size ?? 0)) return;
  call.incomingNotified = true;
  io.to(`user:${call.recipientId}`).emit("call:incoming", {
    callId: call.id,
    callerId: call.callerId,
    callerName: caller.name,
    kind: call.kind,
  });
}

// Uploads in parts need three things from the bucket key: open an upload (s3:PutObject), list its parts and cancel it
// (s3:ListMultipartUploadParts, s3:AbortMultipartUpload). A key that only gets, puts and deletes objects fails the last two.
// The bucket is asked once, when the first big file comes, and again every 5 minutes after a no, so that a fixed policy is noticed.
const multipartState = { checkedAt: 0, ok: false };
let multipartCheck = null;
function multipartAllowed() {
  if (typeof mediaStore.probeMultipart !== "function") return Promise.resolve(false);
  if (multipartState.checkedAt && Date.now() - multipartState.checkedAt < (multipartState.ok ? 3_600_000 : 300_000)) return Promise.resolve(multipartState.ok);
  multipartCheck ??= mediaStore.probeMultipart()
    .then((result) => {
      multipartState.checkedAt = Date.now();
      multipartState.ok = result.ok;
      if (!result.ok) console.warn(`Uploads in parts are off: ${result.reason}. The bucket key needs s3:ListMultipartUploadParts and s3:AbortMultipartUpload.`);
      return result.ok;
    })
    .finally(() => { multipartCheck = null; });
  return multipartCheck;
}

// "live" tells the page how to receive live updates: a Socket.IO connection, or Supabase broadcast.
app.get("/api/health", async (request, response) => {
  const uploads = typeof mediaStore.signUpload === "function" ? "direct" : "server";
  const maxUploadBytes = uploads === "direct" ? maximumDirectUploadBytes : maximumUploadBytes;
  // "gifs" only says whether GIF search is set up (GIPHY_KEY); the key itself never leaves the server.
  const gifSearch = gifs.enabled();
  // "media" names the store only when it is a bucket; no key or setting value is ever shown.
  const store = mediaStore.kind === "s3" ? { media: "s3" } : {};
  // "multipart": a big file may go up in parts (the bucket takes them in parallel and a failed part is sent again on its own).
  // Left out once the bucket has refused the check (see multipartAllowed), so that pages do not try it.
  const parts = typeof mediaStore.startMultipart === "function" && (multipartState.checkedAt === 0 || multipartState.ok) ? { multipart: true } : {};
  // "copies": this server cannot make lighter videos itself, so the phone that sent one makes them (see /api/media/:id/copy).
  const copies = { ...(renditions.canMake ? {} : { copies: "device" }), ...(request.query.photos === "1" ? { photos: await photos.works() } : {}) };
  const encryption = e2ee.state() === "off" ? {} : { e2ee: e2ee.state() };
  if (!realtime) return response.json({ status: "ok", live: "socket", uploads, maxUploadBytes, gifs: gifSearch, ...encryption, ...store, ...parts, ...copies });
  const checks = { status: "ok", live: "broadcast", uploads, maxUploadBytes, gifs: gifSearch, ...encryption, ...store, ...parts, ...copies, database: database.prepare("SELECT 1 AS ok").get().ok === 1 };
  // Deploy check: with the right token, also write and read a file and send a live update.
  const expected = Buffer.from(process.env.INCHAT_HEALTH_TOKEN ?? "");
  const given = Buffer.from(request.get("x-health-token") ?? "");
  if (expected.length && given.length === expected.length && timingSafeEqual(given, expected)) {
    const name = `health-${randomUUID()}.txt`;
    await mediaStore.put(name, Buffer.from("ok"), "text/plain");
    const file = await mediaStore.open(name);
    const bytes = Buffer.isBuffer(file.body) ? file.body : Buffer.concat(await file.body.toArray());
    mediaStore.remove(name);
    await realtime.broadcast([{ topic: realtime.topicOf("health-check"), event: "inchat", payload: {}, private: false }]);
    const stored = bytes.toString() === "ok";
    Object.assign(checks, { media: store.media && stored ? store.media : stored, mediaStore: mediaStore.kind, realtime: true });
  }
  response.json(checks);
});
// Calls ask for our own relay (coturn, see docker-compose.yml). Only a signed-in person is given its password, which
// expires (server/turn.mjs). Without TURN_HOST and TURN_SECRET the list is empty and calls keep the built-in servers.
const turnHost = firstEnv("TURN_HOST");
const turnSecret = firstEnv("TURN_SECRET");
app.get("/api/turn", (request, response) => {
  response.setHeader("Cache-Control", "private, no-store");
  if (!turnHost || !turnSecret) return response.json({ iceServers: [], ttl: 0 });
  // Without Supabase (a run on one computer) nobody is signed in, so nobody is given a password.
  if (!request.authenticatedLocalUserId) return response.status(401).json({ error: apiErrors.signIn });
  response.json({ iceServers: turnServers(turnHost, turnSecret, request.authenticatedLocalUserId), ttl: turnSeconds });
});
app.post("/api/logout", (request, response) => {
  if (request.deviceId) devices.end(request.deviceId);
  clearSessionCookie(response);
  response.json({ signedOut: true });
});

app.delete("/api/account", async (request, response) => {
  const userId = request.body?.userId;
  const confirmationEmail = typeof request.body?.confirmationEmail === "string" ? request.body.confirmationEmail.trim().toLowerCase() : "";
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  const account = userById.get(userId);
  if (confirmationEmail !== account.email.toLowerCase()) {
    return response.status(400).json({ error: "Type the exact email for this account to confirm deletion." });
  }
  // As for setting up a second step: a borrowed phone must not be able to destroy the account.
  if (!await freshSignIn(request)) return response.status(403).json({ error: "First confirm that it is you.", code: "confirm_identity" });
  // TODO: the sign-in at Supabase stays behind. Removing it needs the project's service-role key, which this server is not
  // given. Once it is set (for the server only, never built into the app), call auth.admin.deleteUser for this account here.

  const ownedMedia = database.prepare("SELECT id, storage_name AS storageName FROM media_files WHERE owner_id = ?").all(userId);
  const ownedCopies = [...renditions.copiesOwnedBy(userId), ...photos.copiesOwnedBy(userId)];
  const receivedMedia = database.prepare("SELECT id, owner_id AS ownerId FROM media_files WHERE recipient_id = ? AND owner_id != ?").all(userId, userId);
  const activeShares = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId FROM live_location_shares
    WHERE (sender_id = ? OR recipient_id = ?) AND revoked_at IS NULL
  `).all(userId, userId);
  const survivingUserIds = database.prepare("SELECT id FROM users WHERE id != ?").all(userId).map((row) => row.id);

  for (const [callId, call] of [...activeCalls.entries()]) {
    if (call.callerId === userId || call.recipientId === userId) finishCall(callId, "failed");
  }

  for (const chat of groups.chatsOf(userId)) groups.leave(chat.id, userId);

  database.exec("BEGIN IMMEDIATE");
  try {
    database.prepare("UPDATE media_files SET recipient_id = NULL WHERE recipient_id = ? AND owner_id != ?").run(userId, userId);
    const deleted = database.prepare("DELETE FROM users WHERE id = ?").run(userId);
    knownAccounts.delete(userId);
    if (deleted.changes !== 1) throw new Error("The account no longer exists.");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }

  for (const name of ownedCopies) {
    try { mediaStore.remove(name); }
    catch (error) { console.warn(`Could not remove a copy of an account's file ${name}:`, error); }
  }
  for (const media of ownedMedia) {
    try { mediaStore.remove(media.storageName); }
    catch (error) { console.warn(`Could not remove account media ${media.id}:`, error); }
  }
  for (const media of receivedMedia) {
    try { cleanupMediaIfUnreferenced(media.id, media.ownerId); }
    catch (error) { console.warn(`Could not clean unreferenced media ${media.id}:`, error); }
  }
  for (const share of activeShares) {
    const otherUserId = share.senderId === userId ? share.recipientId : share.senderId;
    io.to(`user:${otherUserId}`).emit("location:revoked", { id: share.id, senderId: share.senderId });
  }
  emitUserChange(survivingUserIds, "account-deleted", { deletedUserId: userId });
  io.in(`user:${userId}`).disconnectSockets(true);
  clearSessionCookie(response);
  response.json({ deleted: true });
});

const loginRow = database.prepare(`
  SELECT users.id, users.email, users.name, users.created_at AS createdAt, profiles.username AS username
  FROM users LEFT JOIN profiles ON profiles.user_id = users.id WHERE users.email = ?
`);
app.post("/api/login", (request, response) => {
  // A device that was let in by scanning has an account already.
  if (request.authenticatedSupabaseUser?.linked) return response.json({ user: userById.get(request.authenticatedSupabaseUser.id), device: request.deviceId });
  const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
  // A phone sign-in names the account itself, so no address is taken from the request.
  const viaPhone = Boolean(request.authenticatedSupabaseUser?.viaPhone);
  const email = viaPhone ? request.authenticatedSupabaseUser.email.toLowerCase() : typeof request.body.email === "string" ? request.body.email.trim().toLowerCase() : "";
  if ((!viaPhone && name.length < 1) || name.length > 60 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return response.status(400).json({ error: "Enter your name and a valid email address." });
  }

  if (email.endsWith(groupEmailDomain) || (!viaPhone && email.endsWith(phoneEmailDomain))) return response.status(400).json({ error: "This email address is reserved." });

  const authUser = request.authenticatedSupabaseUser;
  if (supabaseAuth && (!authUser || authUser.email?.toLowerCase() !== email)) {
    return response.status(401).json({ error: "This email does not match the account you signed in with." });
  }

  const existing = loginRow.get(email);
  const existingUser = existing ? { id: existing.id } : undefined;
  if (viaPhone && !existingUser && !name) return response.status(400).json({ error: "Enter your name to finish making your account.", code: "name_needed" });
  if (!existingUser && limits.refusesSignUp(request, response)) return;
  const id = existingUser?.id ?? authUser?.id ?? randomUUID();
  if (!existingUser) database.prepare("INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)").run(id, email, name, new Date().toISOString());
  // The name of an account that exists is changed in its profile only, so Google cannot change it back.
  if (!existing?.username) account.giveUsername(id, name);
  // The number they signed up with goes on their profile the first time only: after that it is theirs to change or clear.
  if (viaPhone && !existingUser) account.givePhone(id, `+${email.split("@")[0]}`);
  const user = existing ? { id: existing.id, email: existing.email, name: existing.name, createdAt: existing.createdAt } : userById.get(id);
  const token = request.authenticatedAccessToken;
  if (token) {
    setSessionCookie(response, token);
    request.deviceId ??= devices.use(id, account.sessionKey(tokenClaims(token), token), request, signedInAt(tokenClaims(token)))?.id;
  }
  response.json({ user, device: request.deviceId });
});

/** The line under a name in the chat list. */
function chatPreview(message) {
  if (message.kind === "encrypted") return updateNotice;
  if (message.kind === "notice") return message.author === "me" ? `You ${message.text}` : message.text;
  const { files, poll, event, contacts } = message.payload ?? {};
  if (message.payload?.once) return "📷 View once photo";
  if (message.kind === "media" && files?.length) {
    const [first] = files;
    const label = first.name.startsWith("sticker-") ? "Sticker" : first.name.startsWith("videonote-") ? "📹 Video message"
      : first.mimeType.startsWith("image/") ? "📷 Photo" : first.mimeType.startsWith("video/") ? "🎥 Video"
      : first.mimeType.startsWith("audio/") ? "🎤 Voice message" : `📄 ${first.name}`;
    return message.text ? `${label.split(" ")[0]} ${message.text}` : label;
  }
  if (message.kind === "poll") return `📊 ${poll?.question ?? "Poll"}`;
  if (message.kind === "event") return `📅 ${event?.title ?? "Event"}`;
  if (message.kind === "contact") return `👤 ${contacts?.[0]?.name ?? "Contact"}`;
  if (message.kind === "location") return message.payload.liveShareId ? "📍 Live location" : "📍 Location";
  if (message.kind === "feed") return "Shared a post or reel";
  return message.text || "Message";
}

/** The statements that drop what has run out of time. They run first in a request, so what is read after them leaves it out. */
function expiryStatements(now) {
  return {
    expiredMessages: [features.expireStatement()],
    expiredStories: [["DELETE FROM stories WHERE expires_at <= ? RETURNING id, author_id AS authorId, media_id AS mediaId", [now]]],
    expiredNotes: [["DELETE FROM notes WHERE expires_at <= ?", [now]]],
    endedShares: [["UPDATE live_location_shares SET latitude = NULL, longitude = NULL, accuracy = NULL WHERE expires_at <= ? AND revoked_at IS NULL", [now]]],
  };
}

const unreadSql = {
  direct: `
    SELECT messages.sender_id AS peerId, COUNT(*) AS count FROM messages
    JOIN chat_reads ON chat_reads.user_id = messages.recipient_id AND chat_reads.peer_id = messages.sender_id
    WHERE messages.recipient_id = ? AND messages.id > chat_reads.last_read_message_id AND messages.content_type != 'notice' AND NOT EXISTS (SELECT 1 FROM hidden_messages WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id)
    GROUP BY messages.sender_id
  `,
  group: `
    SELECT messages.recipient_id AS peerId, COUNT(*) AS count FROM messages
    LEFT JOIN chat_reads ON chat_reads.user_id = ? AND chat_reads.peer_id = messages.recipient_id
    WHERE messages.recipient_id IN (${groups.mineSql}) AND messages.sender_id != ?
      AND messages.id > COALESCE(chat_reads.last_read_message_id, 0) AND messages.content_type != 'notice' AND NOT EXISTS (SELECT 1 FROM hidden_messages WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id)
    GROUP BY messages.recipient_id
  `,
};

/** `userId`'s device now has `peerId`'s messages up to this one. It never moves back. */
function markDelivered(userId, peerId, messageId) {
  database.prepare(`
    INSERT INTO chat_deliveries (user_id, peer_id, last_message_id) VALUES (?, ?, ?)
    ON CONFLICT(user_id, peer_id) DO UPDATE SET
      last_message_id = CASE WHEN chat_deliveries.last_message_id > excluded.last_message_id THEN chat_deliveries.last_message_id ELSE excluded.last_message_id END
  `).run(userId, peerId, messageId);
  emitUserChange([peerId], "delivered", { contactId: userId });
}

/**
 * The account's data for the app. The answer is put together in rounds: everything that needs nothing but the
 * account is read at once, then what depends on the messages, posts and stories just read, then the replies they quote.
 * With the database far away that is three round trips instead of one for each of about sixty statements.
 *   scope=core    what the chat list needs: chats, calls, requests, chat themes, live locations
 *   scope=social  the rest: feed, stories, notes, people and the storage figures
 *   (no scope)    both, as before
 */
/** Posts with their counts and what this person did with them. The first three values are the account's own id. */
const feedSelect = `
  SELECT posts.id, posts.author_id AS authorId, users.name AS authorName, posts.kind, posts.body,
    posts.media_id AS mediaId, posts.created_at AS createdAt,
    (SELECT COUNT(*) FROM post_likes WHERE post_id = posts.id) AS likeCount,
    (SELECT COUNT(*) FROM post_comments WHERE post_id = posts.id) AS commentCount,
    (SELECT COUNT(*) FROM post_reposts WHERE post_id = posts.id) AS repostCount,
    EXISTS(SELECT 1 FROM post_likes WHERE post_id = posts.id AND user_id = ?) AS liked,
    EXISTS(SELECT 1 FROM saved_posts WHERE post_id = posts.id AND user_id = ?) AS saved,
    EXISTS(SELECT 1 FROM post_reposts WHERE post_id = posts.id AND user_id = ?) AS reposted
  FROM posts JOIN users ON users.id = posts.author_id`;
/** How many of the newest posts come with the app's data; older ones come in pages (GET /api/feed). */
const feedPage = 100;
/** A post with several photos lists all of them, in order; the first is also the post's own media. */
const galleryQuery = "SELECT post_id AS postId, media_id AS mediaId FROM post_media WHERE post_id IN (?) ORDER BY post_id, place";
const galleriesOf = (rows) => {
  const byPost = new Map();
  for (const { postId, mediaId } of rows) byPost.set(postId, [...(byPost.get(postId) ?? []), mediaId]);
  return byPost;
};
function publicPost(post, viewerId, galleries, connectionStatus) {
  const gallery = (galleries.get(post.id) ?? []).map((id) => mediaById(id, viewerId)).filter(Boolean);
  return {
    id: post.id,
    authorId: post.authorId,
    authorName: post.authorName,
    initials: initials(post.authorName),
    connectionStatus,
    kind: post.kind,
    caption: post.body,
    media: post.mediaId ? mediaById(post.mediaId, viewerId) : null,
    ...(gallery.length > 1 ? { gallery } : {}),
    createdAt: post.createdAt,
    likeCount: Number(post.likeCount),
    commentCount: Number(post.commentCount),
    repostCount: Number(post.repostCount),
    liked: Boolean(post.liked),
    saved: Boolean(post.saved),
    reposted: Boolean(post.reposted),
  };
}
app.get("/api/bootstrap", (request, response) => {
  // Everything below runs in one go, without a pause, so the prepared rows can never mix with another request.
  try {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const scope = request.query.scope === "core" || request.query.scope === "social" ? request.query.scope : "all";
  // ?recent=20: only the last messages of each chat, for an app that has the others and heard of a new one. A tenth of the data.
  const perChat = Math.min(100, Math.max(10, Math.trunc(Number(request.query.recent)) || 100));
  const withChats = scope !== "social";
  const withSocial = scope !== "core";
  const nowIso = new Date().toISOString();

  const plan = {
    ...expiryStatements(nowIso),
    me: [["SELECT id, email, name, created_at AS createdAt FROM users WHERE id = ?", [userId]]],
    profileRows: [account.profileQuery()],
    contacts: [[`
      SELECT users.id, users.name, users.created_at AS createdAt, users.last_seen_at AS lastSeenAt
      FROM users
      WHERE users.id != ? AND users.id IN (
        SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END FROM connections WHERE user_a_id = ? OR user_b_id = ?
        UNION SELECT CASE WHEN user_a_id = ? THEN user_b_id ELSE user_a_id END FROM admin_chats WHERE user_a_id = ? OR user_b_id = ?
      )
      ORDER BY users.name COLLATE NOCASE
    `, Array(7).fill(userId)]],
    adminRows: [admin.whoQuery()],
    groupChats: [groups.chatsQuery(userId)],
    incoming: [[`
      SELECT requests.id, requests.sender_id AS senderId, users.name AS senderName, requests.created_at AS createdAt
      FROM connection_requests AS requests
      JOIN users ON users.id = requests.sender_id
      WHERE requests.recipient_id = ? AND requests.status = 'pending'
      ORDER BY requests.created_at, requests.id
    `, [userId]]],
    ...features.boxQueries(userId),
    ...groups.boxQueries(userId),
    ...e2ee.boxQueries(),
    ...(realtime ? { online: [realtime.onlineQuery()] } : {}),
  };
  if (withChats) {
    Object.assign(plan, {
      messages: [[`
        WITH visible_messages AS (
          SELECT id, sender_id AS senderId, recipient_id AS recipientId, body, content_type AS kind,
            metadata_json AS payloadJson, created_at AS createdAt, client_id AS clientId,
            CASE WHEN recipient_id IN (SELECT id FROM chat_groups) OR sender_id = ? THEN recipient_id ELSE sender_id END AS peerId,
            ROW_NUMBER() OVER (
              PARTITION BY CASE WHEN recipient_id IN (SELECT id FROM chat_groups) OR sender_id = ? THEN recipient_id ELSE sender_id END
              ORDER BY id DESC
            ) AS conversationRank,
            COUNT(*) OVER (
              PARTITION BY CASE WHEN recipient_id IN (SELECT id FROM chat_groups) OR sender_id = ? THEN recipient_id ELSE sender_id END
            ) AS conversationCount
          FROM messages
          WHERE (sender_id = ? OR recipient_id = ? OR recipient_id IN (${groups.mineSql}))
            AND NOT EXISTS (
              SELECT 1 FROM hidden_messages
              WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id
            )
        )
        SELECT * FROM visible_messages
        WHERE conversationRank <= ${perChat}
        ORDER BY createdAt, id
      `, [userId, userId, userId, userId, userId, userId, userId]]],
      chatThemes: [["SELECT peer_id AS peerId, theme_json AS themeJson, updated_at AS updatedAt FROM chat_preferences WHERE user_id = ? ORDER BY updated_at DESC", [userId]]],
      reads: [["SELECT user_id AS userId, peer_id AS peerId, last_read_message_id AS lastReadMessageId, updated_at AS updatedAt FROM chat_reads WHERE user_id = ? OR peer_id = ?", [userId, userId]]],
      deliveries: [["SELECT user_id AS userId, peer_id AS peerId, last_message_id AS lastMessageId FROM chat_deliveries WHERE user_id = ? OR peer_id = ?", [userId, userId]]],
      unreadDirect: [[unreadSql.direct, [userId, userId]]],
      unreadGroup: [[unreadSql.group, [userId, userId, userId, userId]]],
      calls: [[`
        SELECT calls.id, calls.caller_id AS callerId, calls.recipient_id AS recipientId, calls.kind, calls.created_at AS createdAt,
          calls.ended_at AS endedAt, calls.status, calls.duration_seconds AS durationSeconds,
          caller.name AS callerName, recipient.name AS recipientName
        FROM calls
        JOIN users AS caller ON caller.id = calls.caller_id
        JOIN users AS recipient ON recipient.id = calls.recipient_id
        WHERE (calls.caller_id = ? OR calls.recipient_id = ?)
          AND EXISTS (
            SELECT 1 FROM (SELECT user_a_id, user_b_id FROM connections UNION SELECT user_a_id, user_b_id FROM admin_chats) AS link
            WHERE (link.user_a_id = calls.caller_id AND link.user_b_id = calls.recipient_id)
              OR (link.user_b_id = calls.caller_id AND link.user_a_id = calls.recipient_id)
          )
          AND NOT EXISTS (
            SELECT 1 FROM hidden_calls
            WHERE hidden_calls.user_id = ? AND hidden_calls.call_id = calls.id
          )
        ORDER BY calls.created_at DESC, calls.id DESC
        LIMIT 100
      `, [userId, userId, userId]]],
      shares: [[`
        SELECT id, sender_id AS senderId, recipient_id AS recipientId, latitude, longitude, accuracy,
          created_at AS createdAt, updated_at AS updatedAt, expires_at AS expiresAt
        FROM live_location_shares
        WHERE (sender_id = ? OR recipient_id = ?) AND revoked_at IS NULL AND expires_at > ?
      `, [userId, userId, nowIso]]],
    });
  }
  if (withSocial) {
    Object.assign(plan, {
      feed: [[`${feedSelect} ORDER BY posts.created_at DESC, posts.id DESC LIMIT ${feedPage}`, [userId, userId, userId]]],
      stories: [[`
        SELECT stories.id, stories.author_id AS authorId, users.name AS authorName, stories.body, stories.audience,
          stories.media_id AS mediaId, stories.created_at AS createdAt, stories.expires_at AS expiresAt,
          EXISTS (SELECT 1 FROM story_views WHERE story_views.story_id = stories.id AND story_views.viewer_id = ?) AS viewed
        FROM stories JOIN users ON users.id = stories.author_id
        WHERE stories.expires_at > ?
        ORDER BY stories.created_at DESC LIMIT 200
      `, [userId, nowIso]]],
      connections: [["SELECT user_a_id AS a, user_b_id AS b FROM connections", []]],
      outgoing: [["SELECT recipient_id AS contactId FROM connection_requests WHERE sender_id = ? AND status = 'pending'", [userId]]],
      people: [["SELECT id, name, last_seen_at AS lastSeenAt FROM users WHERE id != ? AND email NOT LIKE '%@groups.invalid' ORDER BY name COLLATE NOCASE", [userId]]],
      near: [[nearSql, nearValues(userId)]],
      contactMatches: [["SELECT owner_id AS ownerId, person_id AS personId FROM contact_matches WHERE owner_id = ? OR person_id = ?", [userId, userId]]],
      followed: [["SELECT followee_id AS id FROM follows WHERE follower_id = ? AND status = 'accepted'", [userId]]],
      notes: [[`
        SELECT notes.id, notes.author_id AS authorId, users.name AS authorName, notes.body,
          notes.created_at AS createdAt, notes.expires_at AS expiresAt
        FROM notes JOIN users ON users.id = notes.author_id
        WHERE notes.expires_at > ? ORDER BY notes.created_at DESC LIMIT 200
      `, [nowIso]]],
      followRequests: [[`
        SELECT follows.follower_id AS followerId, users.name AS followerName, follows.created_at AS createdAt
        FROM follows JOIN users ON users.id = follows.follower_id
        WHERE follows.followee_id = ? AND follows.status = 'pending'
        ORDER BY follows.created_at
      `, [userId]]],
      following: [["SELECT followee_id AS followeeId, status, created_at AS createdAt FROM follows WHERE follower_id = ? ORDER BY created_at DESC", [userId]]],
      storage: [storageQuery(userId)],
    });
  }
  const first = readRound(plan);
  const user = first.me[0];
  if (!user) return response.status(404).json({ error: "This account was not found. Please sign in again." });
  for (const story of first.expiredStories) if (story.mediaId) cleanupMediaIfUnreferenced(story.mediaId, story.authorId);
  dropExpiredMessages(first.expiredMessages);
  const isOnline = onlineChecker(first.online);

  // Round two: what the messages, posts and stories just read point to.
  const messageRows = first.messages ?? [];
  const feedRows = first.feed ?? [];
  const storyRows = first.stories ?? [];
  const parsed = messageRows.map((message) => ({ message, payload: parseJson(message.payloadJson, {}) ?? {} }));
  const uniqueIds = (ids) => [...new Set(ids.filter((id) => typeof id === "string" && id))];
  const ofKind = (kind) => messageRows.filter((message) => message.kind === kind).map((message) => message.id);
  const second = readRound({
    ...features.messageQueries(messageRows.map((message) => message.id)),
    media: chunked(mediaSql, uniqueIds([...feedRows, ...storyRows].map((row) => row.mediaId).concat(parsed.flatMap(({ payload }) => Array.isArray(payload.mediaIds) ? payload.mediaIds : [])))),
    gallery: chunked(galleryQuery, feedRows.map((row) => row.id)),
    choices: chunked(choiceQuery, ofKind("poll")),
    rsvps: chunked(rsvpQuery, ofKind("event")),
    posts: chunked(sharedPostQuery, uniqueIds(parsed.filter(({ message }) => message.kind === "feed").map(({ payload }) => payload.postId))),
    shares: chunked(shareQuery, uniqueIds(parsed.filter(({ message }) => message.kind === "location").map(({ payload }) => payload.shareId))),
  });
  // Round three: the messages that were replied to, and the pictures of the posts that were shared into chats.
  const known = new Set(second.media.map((row) => row.id));
  const third = readRound({
    ...features.replyQueries(second.boxMeta),
    media: chunked(mediaSql, uniqueIds([...second.posts, ...second.gallery].map((row) => row.mediaId)).filter((id) => !known.has(id))),
  });
  prepared = {
    media: new Map([...second.media, ...third.media].map((row) => [row.id, row])),
    choices: second.choices,
    rsvps: second.rsvps,
    posts: new Map(second.posts.map((row) => [row.id, row])),
    shares: new Map(second.shares.map((row) => [row.id, row])),
  };
  features.openBox(userId, { ...first, ...second, boxReplies: third.boxReplies });
  groups.openBox(first);
  // With the box open, whether a person may see a birthday or number is decided from the rows already read.
  const profiles = account.profiles(userId, first.profileRows);
  for (const [id, profile] of profiles) profiles.set(id, features.trimProfile(id, userId, profile));

  const result = { user: { ...user, ...(profiles.get(userId) ?? { username: "", bio: "", pronouns: "", avatarUrl: "" }) } };
  const adminId = first.adminRows[0]?.id;
  if (adminId === userId) result.user.admin = true;
  const friendIds = new Set(first.boxContacts.map((row) => row.id));
  const contacts = [...first.contacts, ...first.groupChats];
  const incomingRequests = first.incoming.map((entry) => ({ ...entry, senderUsername: profiles.get(entry.senderId)?.username ?? "" }));

  if (withChats) {
    const sealChat = e2ee.decorator(userId, first);
    const byChat = new Map();
    for (const message of messageRows) {
      const chatRows = byChat.get(message.peerId);
      if (chatRows) chatRows.push(message); else byChat.set(message.peerId, [message]);
    }
    const themes = new Map(first.chatThemes.map((row) => [row.peerId, row.themeJson]));
    const myReads = new Map(first.reads.filter((row) => row.userId === userId).map((row) => [row.peerId, row]));
    const theirReads = new Map(first.reads.filter((row) => row.peerId === userId).map((row) => [row.userId, row]));
    const theirDeliveries = new Map(first.deliveries.filter((row) => row.peerId === userId).map((row) => [row.userId, Number(row.lastMessageId)]));
    const unreadCounts = new Map([...first.unreadDirect, ...first.unreadGroup].map((row) => [row.peerId, Number(row.count)]));
    const chats = contacts.map((contact) => {
      const [bg, fg] = avatarColors(contact.name);
      const contactMessages = byChat.get(contact.id) ?? [];
      const messages = contactMessages
        .map((message) => ({
          id: message.id,
          author: message.senderId === userId ? "me" : "them",
          text: message.kind === "encrypted" ? updateNotice : message.body,
          kind: message.kind,
          payload: messagePayload(message, userId),
          time: displayTime(message.createdAt),
          createdAt: message.createdAt,
          ...(message.clientId && message.senderId === userId ? { clientId: message.clientId } : {}),
        }));
      const lastMessage = messages[messages.length - 1];
      const readMarker = myReads.get(contact.id);
      const peerReadMarker = theirReads.get(contact.id);
      const unread = unreadCounts.get(contact.id) ?? 0;
      return {
        id: contact.id,
        name: contact.name,
        avatarUrl: profiles.get(contact.id)?.avatarUrl ?? "",
        username: profiles.get(contact.id)?.username ?? "",
        bio: profiles.get(contact.id)?.bio ?? "",
        initials: initials(contact.name),
        preview: lastMessage ? chatPreview(lastMessage) : "Start a conversation",
        time: lastMessage ? lastMessage.time : "",
        lastMessageAt: lastMessage?.createdAt ?? null,
        unread,
        lastReadMessageId: readMarker?.lastReadMessageId ?? 0,
        lastReadAt: readMarker?.updatedAt ?? null,
        peerLastReadMessageId: peerReadMarker?.lastReadMessageId ?? 0,
        peerLastReadAt: peerReadMarker?.updatedAt ?? null,
        peerDeliveredMessageId: theirDeliveries.get(contact.id) ?? 0,
        theme: storedChatTheme(parseJson(themes.get(contact.id))),
        bg,
        fg,
        online: isOnline(contact.id),
        lastSeenAt: contact.lastSeenAt,
        hasMoreMessages: Boolean(contactMessages.length && contactMessages[0].conversationCount > contactMessages.length),
        ...(contact.id === adminId ? { admin: true } : {}),
        // The admin opened this chat without asking.
        ...([userId, contact.id].includes(adminId) && !friendIds.has(contact.id) && !groups.groupOf(contact.id) ? { byAdmin: true } : {}),
        messages,
      };
    });
    const calls = first.calls.map((call) => {
      const contactId = call.callerId === userId ? call.recipientId : call.callerId;
      const name = call.callerId === userId ? call.recipientName : call.callerName;
      const [bg, fg] = avatarColors(name);
      return {
        id: call.id,
        contactId,
        name,
        initials: initials(name),
        bg,
        fg,
        kind: call.kind,
        direction: call.callerId === userId ? "outgoing" : "incoming",
        status: call.status,
        durationSeconds: call.durationSeconds,
        time: displayTime(call.createdAt),
        createdAt: call.createdAt,
        endedAt: call.endedAt,
      };
    });
    // The messages in this answer have reached this person: their senders' ticks turn to two.
    const reached = new Map(first.deliveries.filter((row) => row.userId === userId).map((row) => [row.peerId, Number(row.lastMessageId)]));
    for (const contact of first.contacts) {
      const newest = (byChat.get(contact.id) ?? []).reduce((top, message) => message.senderId === contact.id ? Math.max(top, message.id) : top, 0);
      if (newest > (reached.get(contact.id) ?? 0)) markDelivered(userId, contact.id, newest);
    }
    Object.assign(result, {
      chats: chats.map((chat) => sealChat(groups.decorateChat(features.decorateChat(chat, userId), userId))),
      calls,
      incomingRequests,
      locationShares: first.shares,
      chatPreferences: first.chatThemes.map((preference) => ({
        contactId: preference.peerId,
        theme: storedChatTheme(parseJson(preference.themeJson)),
        updatedAt: preference.updatedAt,
      })),
    });
  }

  if (withSocial) {
    const connectedIds = friendIds;
    const incomingIds = new Set(incomingRequests.map((entry) => entry.senderId));
    const outgoingIds = new Set(first.outgoing.map((entry) => entry.contactId));
    // How many friends each person shares with this one.
    const mutual = new Map();
    for (const { a, b } of first.connections) {
      if (connectedIds.has(a) && b !== userId) mutual.set(b, (mutual.get(b) ?? 0) + 1);
      if (connectedIds.has(b) && a !== userId) mutual.set(a, (mutual.get(a) ?? 0) + 1);
    }
    // People from someone's phone contacts are suggested to both, as long as the other person may be found that way.
    const inMyContacts = new Set(first.contactMatches.filter((row) => row.ownerId === userId).map((row) => row.personId));
    const haveMe = new Set(first.contactMatches.filter((row) => row.personId === userId).map((row) => row.ownerId));
    const contactMark = (id) => !(inMyContacts.has(id) || haveMe.has(id)) || !(features.allows(id, userId, "findByPhone") || features.allows(id, userId, "email")) ? "" : inMyContacts.has(id) ? "mine" : "theirs";
    const nearIds = new Set(first.near.map((row) => row.id));
    const directory = first.people.map((contact) => {
      const [bg, fg] = avatarColors(contact.name);
      const status = connectedIds.has(contact.id)
        ? "connected"
        : incomingIds.has(contact.id)
          ? "incoming"
          : outgoingIds.has(contact.id)
            ? "outgoing"
            : "available";
      return {
        ...contact,
        initials: initials(contact.name),
        bg,
        fg,
        online: nearIds.has(contact.id) && isOnline(contact.id),
        lastSeenAt: nearIds.has(contact.id) ? contact.lastSeenAt : null,
        mutual: mutual.get(contact.id) ?? 0,
        contact: contactMark(contact.id),
        status,
        ...(profiles.get(contact.id) ?? { username: "", bio: "", pronouns: "", avatarUrl: "" }),
      };
    });
    const privateIds = features.privateAccounts();
    const followedIds = new Set(first.followed.map((row) => row.id));
    const canSeePostsOf = (authorId) => authorId === userId || !privateIds.has(authorId) || connectedIds.has(authorId) || followedIds.has(authorId);
    for (const person of directory) person.private = !canSeePostsOf(person.id);
    const directoryById = new Map(directory.map((contact) => [contact.id, contact]));
    const connectionStatusFor = (authorId) => authorId === userId ? "self" : directoryById.get(authorId)?.status ?? "available";
    const galleries = galleriesOf(second.gallery ?? []);
    const feed = feedRows.filter((post) => canSeePostsOf(post.authorId) && !features.blockBetween(post.authorId, userId)).map((post) => publicPost(post, userId, galleries, connectionStatusFor(post.authorId)));
    const visibleIds = new Set([userId, ...connectedIds]);
    const updates = storyRows.filter((story) => visibleIds.has(story.authorId) && !features.blockBetween(story.authorId, userId) && features.canSeeStory(story.authorId, userId, story.audience)).map((story) => ({
      audience: story.audience === "close" ? "close" : "all",
      id: story.id,
      authorId: story.authorId,
      authorName: story.authorName,
      initials: initials(story.authorName),
      connectionStatus: connectionStatusFor(story.authorId),
      body: story.body,
      caption: story.body,
      media: story.mediaId ? mediaById(story.mediaId, userId) : null,
      createdAt: story.createdAt,
      expiresAt: story.expiresAt,
      viewed: Boolean(story.viewed),
    }));
    const notes = first.notes.filter((note) => visibleIds.has(note.authorId) && !features.blockBetween(note.authorId, userId))
      .map((note) => ({
        ...note,
        text: note.body,
        initials: initials(note.authorName),
        connectionStatus: connectionStatusFor(note.authorId),
      }));
    Object.assign(result, {
      directory: directory.map((person) => features.decoratePerson(person, userId)),
      storage: first.storage[0],
      feed,
      // Where the older posts begin (GET /api/feed); null when these are all.
      feedNext: feedRows.length === feedPage ? { before: feedRows.at(-1).createdAt, beforeId: feedRows.at(-1).id } : null,
      updates,
      notes,
      followRequests: first.followRequests,
      following: first.following,
    });
  }
  response.json(result);
  } finally {
    prepared = null;
    features.closeBox();
    groups.closeBox();
  }
});

/** Who of the people near this one is online now, and since when the others are not: all that a page needs when someone comes or goes. */
app.get("/api/presence", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? (typeof request.query.userId === "string" ? request.query.userId : "");
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  const people = database.prepare(`SELECT id, last_seen_at AS lastSeenAt FROM users WHERE id IN (${nearSql})`).all(...nearValues(userId));
  const isOnline = onlineChecker();
  // Like the bootstrap: everything runs in one go, so the open box never mixes with another request.
  features.openBoxFor(userId, []);
  try {
    response.json({ people: people.map((person) => features.decoratePerson({ id: person.id, online: isOnline(person.id), lastSeenAt: person.lastSeenAt }, userId)) });
  } finally {
    features.closeBox();
  }
});

app.get("/api/chats/:contactId/messages", (request, response) => {
  const userId = request.authenticatedLocalUserId;
  const contactId = request.params.contactId;
  const beforeId = Number(request.query.before);
  const requestedLimit = request.query.limit === undefined ? 50 : Number(request.query.limit);
  if (!Number.isSafeInteger(beforeId) || beforeId < 1 || !Number.isSafeInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
    return response.status(400).json({ error: "A positive message cursor and a limit from 1 to 100 are required." });
  }
  if (!isValidUser(userId) || !isConnected(userId, contactId)) {
    return response.status(404).json({ error: "This conversation is not available." });
  }
  const isGroupChat = Boolean(groups.groupOf(contactId));
  const rows = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, body, content_type AS kind,
      metadata_json AS payloadJson, created_at AS createdAt
    FROM messages
    WHERE ${isGroupChat ? "recipient_id = ?" : "((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))"}
      AND id < ?
      AND NOT EXISTS (
        SELECT 1 FROM hidden_messages
        WHERE hidden_messages.user_id = ? AND hidden_messages.message_id = messages.id
      )
    ORDER BY id DESC
    LIMIT ?
  `).all(...(isGroupChat ? [contactId] : [userId, contactId, contactId, userId]), beforeId, userId, requestedLimit + 1);
  const hasMore = rows.length > requestedLimit;
  const page = rows.slice(0, requestedLimit).reverse();
  if (!page.length) return response.json({ messages: [], hasMore });
  try {
    openPage(userId, page);
    const messages = page.map((message) => ({
      id: message.id,
      author: message.senderId === userId ? "me" : "them",
      text: message.kind === "encrypted" ? updateNotice : message.body,
      kind: message.kind,
      payload: messagePayload(message, userId),
      time: displayTime(message.createdAt),
      createdAt: message.createdAt,
    }));
    response.json({ messages: messages.map((message) => features.decorate(message, userId)), hasMore });
  } finally {
    closePage();
  }
});

const notTakingRequests = "This person is not taking new requests.";
const hasAsked = (senderId, recipientId) => Boolean(database.prepare("SELECT 1 FROM connection_requests WHERE sender_id = ? AND recipient_id = ? AND status = 'pending'").get(senderId, recipientId));

app.post("/api/connection-requests", (request, response) => {
  const { senderId, recipientId } = request.body;
  if (typeof senderId !== "string" || typeof recipientId !== "string" || senderId === recipientId) {
    return response.status(400).json({ error: "Choose another account to connect with." });
  }
  if (!userById.get(senderId) || !userById.get(recipientId)) {
    return response.status(404).json({ error: "One of these accounts no longer exists." });
  }
  if (groups.groupOf(recipientId) || groups.hasBlocked(senderId, recipientId) || groups.hasBlocked(recipientId, senderId)) {
    return response.status(403).json({ error: "This account is not available for connection." });
  }
  if (groups.areFriends(senderId, recipientId)) {
    return response.status(409).json({ error: "You are already connected to this account." });
  }
  if (!features.allows(recipientId, senderId, "messages") && !hasAsked(recipientId, senderId)) return response.status(403).json({ error: notTakingRequests });
  const existing = database.prepare(`
    SELECT id FROM connection_requests WHERE sender_id = ? AND recipient_id = ? AND status = 'pending'
  `).get(senderId, recipientId);
  if (existing) return response.json({ id: existing.id, status: "pending" });

  const createdAt = new Date().toISOString();
  const result = database.prepare(`
    INSERT INTO connection_requests (sender_id, recipient_id, created_at) VALUES (?, ?, ?)
  `).run(senderId, recipientId, createdAt);
  emitConnectionChanged([senderId, recipientId]);
  response.status(201).json({ id: Number(result.lastInsertRowid), status: "pending" });
});

app.post("/api/follows", (request, response) => {
  const { followerId, followeeId } = request.body;
  if (!isValidUser(followerId) || !isValidUser(followeeId) || followerId === followeeId) {
    return response.status(400).json({ error: "Choose two different existing accounts." });
  }
  if (groups.areFriends(followerId, followeeId)) {
    const createdAt = new Date().toISOString();
    database.prepare(`
      INSERT INTO follows (follower_id, followee_id, status, created_at, handled_at)
      VALUES (?, ?, 'accepted', ?, ?)
      ON CONFLICT(follower_id, followee_id) DO UPDATE SET
        status = 'accepted', created_at = excluded.created_at, handled_at = excluded.handled_at
    `).run(followerId, followeeId, createdAt, createdAt);
    emitUserChange([followerId, followeeId], "follow");
    return response.status(201).json({ status: "accepted" });
  }
  if (groups.groupOf(followeeId) || groups.hasBlocked(followerId, followeeId) || groups.hasBlocked(followeeId, followerId)) {
    return response.status(403).json({ error: "This account is not available for connection." });
  }
  if (!features.allows(followeeId, followerId, "messages") && !hasAsked(followeeId, followerId)) return response.status(403).json({ error: notTakingRequests });
  const existing = database.prepare(`
    SELECT id FROM connection_requests
    WHERE sender_id = ? AND recipient_id = ? AND status = 'pending'
  `).get(followerId, followeeId);
  if (existing) {
    database.prepare(`
      INSERT INTO follows (follower_id, followee_id, status, created_at)
      VALUES (?, ?, 'pending', ?)
      ON CONFLICT(follower_id, followee_id) DO UPDATE SET status = 'pending', handled_at = NULL
    `).run(followerId, followeeId, new Date().toISOString());
    emitUserChange([followerId, followeeId], "follow");
    return response.json({ requestId: existing.id, status: "pending" });
  }
  const createdAt = new Date().toISOString();
  const result = database.prepare(`
    INSERT INTO connection_requests (sender_id, recipient_id, created_at) VALUES (?, ?, ?)
  `).run(followerId, followeeId, createdAt);
  database.prepare(`
    INSERT INTO follows (follower_id, followee_id, status, created_at)
    VALUES (?, ?, 'pending', ?)
    ON CONFLICT(follower_id, followee_id) DO UPDATE SET status = 'pending', created_at = excluded.created_at, handled_at = NULL
  `).run(followerId, followeeId, createdAt);
  emitUserChange([followerId, followeeId], "follow");
  emitConnectionChanged([followerId, followeeId]);
  response.status(201).json({ requestId: Number(result.lastInsertRowid), status: "pending" });
});

app.delete("/api/follows", (request, response) => {
  const { followerId, followeeId } = request.body;
  if (!isValidUser(followerId) || !isValidUser(followeeId) || followerId === followeeId) {
    return response.status(400).json({ error: "Choose two different existing accounts." });
  }
  const result = database.prepare(`
    DELETE FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'accepted'
  `).run(followerId, followeeId);
  if (result.changes > 0) emitUserChange([followerId, followeeId], "follow");
  response.json({ unfollowed: result.changes > 0 });
});

app.post("/api/connection-requests/:requestId/accept", (request, response) => {
  const requestId = Number(request.params.requestId);
  const { userId } = request.body;
  if (!Number.isSafeInteger(requestId) || typeof userId !== "string") {
    return response.status(400).json({ error: "A valid request and account are required." });
  }
  const connectionRequest = database.prepare(`
    SELECT sender_id AS senderId, recipient_id AS recipientId
    FROM connection_requests WHERE id = ? AND recipient_id = ? AND status = 'pending'
  `).get(requestId, userId);
  if (!connectionRequest) return response.status(404).json({ error: "This connection request is no longer available." });

  const [userAId, userBId] = [connectionRequest.senderId, connectionRequest.recipientId].sort();
  const handledAt = new Date().toISOString();
  const made = database.prepare("INSERT OR IGNORE INTO connections (user_a_id, user_b_id, created_at) VALUES (?, ?, ?)")
    .run(userAId, userBId, handledAt);
  database.prepare(`
    UPDATE connection_requests SET status = 'accepted', handled_at = ?
    WHERE status = 'pending' AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
  `).run(handledAt, userAId, userBId, userBId, userAId);
  database.prepare(`
    UPDATE follows SET status = 'accepted', handled_at = ?
    WHERE follower_id = ? AND followee_id = ?
  `).run(handledAt, connectionRequest.senderId, connectionRequest.recipientId);
  // A new chat starts with the timer its starter chose (Settings › Privacy › Auto-delete messages).
  if (made.changes > 0 && features.startTimer(connectionRequest.senderId, connectionRequest.recipientId, account.prefsOf(connectionRequest.senderId))) {
    emitUserChange([connectionRequest.senderId, connectionRequest.recipientId], "chat-flags");
  }
  emitConnectionChanged([connectionRequest.senderId, connectionRequest.recipientId]);
  response.json({ connected: true });
});

app.post("/api/connection-requests/:requestId/decline", (request, response) => {
  const requestId = Number(request.params.requestId);
  const { userId } = request.body;
  if (!Number.isSafeInteger(requestId) || typeof userId !== "string") {
    return response.status(400).json({ error: "A valid request and account are required." });
  }
  const connectionRequest = database.prepare(`
    SELECT sender_id AS senderId, recipient_id AS recipientId
    FROM connection_requests WHERE id = ? AND recipient_id = ? AND status = 'pending'
  `).get(requestId, userId);
  if (!connectionRequest) return response.status(404).json({ error: "This connection request is no longer available." });

  database.prepare("UPDATE connection_requests SET status = 'declined', handled_at = ? WHERE id = ?")
    .run(new Date().toISOString(), requestId);
  database.prepare(`
    UPDATE follows SET status = 'declined', handled_at = ?
    WHERE follower_id = ? AND followee_id = ?
  `).run(new Date().toISOString(), connectionRequest.senderId, connectionRequest.recipientId);
  emitConnectionChanged([connectionRequest.senderId, connectionRequest.recipientId]);
  response.json({ declined: true });
});

/** The file name and type rules for every upload. */
function checkUpload(mimeType, originalName) {
  const expectedExtension = allowedMediaTypes.get(mimeType);
  if (!expectedExtension) return { status: 415, error: "This media type is not supported." };
  if (
    originalName.length < 1 || originalName.length > 120 ||
    basename(originalName) !== originalName ||
    /[\\/:*?"<>|\u0000-\u001f]/.test(originalName) ||
    originalName.endsWith(".") || originalName.endsWith(" ") || originalName === "." || originalName === ".."
  ) return { status: 400, error: "X-File-Name must be a plain, safe file name (1–120 characters)." };
  const extension = extname(originalName).toLowerCase();
  if (extension !== expectedExtension && !(mimeType === "image/jpeg" && extension === ".jpeg")) {
    return { status: 415, error: "The filename extension does not match Content-Type." };
  }
  return { extension: expectedExtension };
}

/** A picture's or video's width and height in pixels from its sender, or nothing. */
function pictureSize(mimeType, width, height) {
  const sides = [Number(width), Number(height)];
  return /^(image|video)\//.test(mimeType) && sides.every((side) => Number.isInteger(side) && side > 0 && side <= 30_000) ? sides : [null, null];
}

function saveMediaRow(ownerId, originalName, mimeType, byteSize, storageName, size, bytes = null) {
  const id = randomUUID();
  database.prepare(`
    INSERT INTO media_files (id, owner_id, original_name, mime_type, byte_size, storage_name, created_at, width, height)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, ownerId, originalName, mimeType, byteSize, storageName, new Date().toISOString(), ...size);
  if (mimeType.startsWith("video/")) renditions.poke();
  // A photo that came through here is still in memory: its small copies are made at once.
  else if (bytes) photos.prepare({ id, mime_type: mimeType, byte_size: byteSize, storage_name: storageName }, bytes);
  return id;
}

app.post("/api/media", express.raw({ type: () => true, limit: maximumUploadBytes }), async (request, response) => {
  const ownerId = request.get("x-user-id");
  if (!isValidUser(ownerId)) return response.status(400).json({ error: "A valid X-User-Id header is required." });
  if (!Buffer.isBuffer(request.body) || request.body.length < 1) {
    return response.status(400).json({ error: "Upload a non-empty raw file body." });
  }
  const mimeType = (request.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!allowedMediaTypes.has(mimeType)) return response.status(415).json({ error: "This media type is not supported." });
  if (!mediaSignatureMatches(mimeType, request.body)) return response.status(415).json({ error: "The file signature does not match Content-Type." });
  let originalName;
  try {
    originalName = decodeURIComponent(request.get("x-file-name") ?? "");
  } catch {
    return response.status(400).json({ error: "X-File-Name must be URL encoded." });
  }
  const checked = checkUpload(mimeType, originalName);
  if (checked.error) return response.status(checked.status).json({ error: checked.error });
  const storageName = `${randomUUID()}${checked.extension}`;
  await mediaStore.put(storageName, request.body, mimeType);
  let id;
  try {
    id = saveMediaRow(ownerId, originalName, mimeType, request.body.length, storageName, pictureSize(mimeType, request.get("x-media-width"), request.get("x-media-height")), request.body);
  } catch (error) {
    mediaStore.remove(storageName);
    throw error;
  }
  response.status(201).json({ media: mediaById(id) });
});

// Files too big for one function request are uploaded by the browser straight to Blob or to the S3 bucket,
// into its own folder, and then checked here like any other upload before they can be shared.
if (typeof mediaStore.signUpload === "function") {
  const uploadPath = (request, pathname) => {
    const match = typeof pathname === "string" ? pathname.match(/^media\/([\w-]+)\/[0-9a-f-]{36}(\.[a-z0-9]{2,5})$/) : null;
    return match && match[1] === request.authenticatedLocalUserId ? { storageName: pathname.slice("media/".length), extension: match[2] } : null;
  };

  app.post("/api/media/upload-url", async (request, response) => {
    let allowed = true;
    const answer = await mediaStore.signUpload(request, request.body, (pathname) => {
      const target = uploadPath(request, pathname);
      const types = [...allowedMediaTypes].filter(([, extension]) => extension === target?.extension || (extension === ".jpg" && target?.extension === ".jpeg")).map(([type]) => type);
      if (!types.length) {
        allowed = false;
        throw new Error("This upload is not allowed.");
      }
      return { allowedContentTypes: types, maximumSizeInBytes: maximumDirectUploadBytes };
    }).catch((error) => {
      if (allowed) throw error;
      return null;
    });
    if (!answer) return response.status(400).json({ error: "This upload is not allowed." });
    response.json(answer);
  });

  app.post("/api/media/complete", async (request, response) => {
    const { pathname, name, mimeType } = request.body ?? {};
    const target = uploadPath(request, pathname);
    if (!target || typeof name !== "string" || typeof mimeType !== "string") return response.status(400).json({ error: "This upload is not allowed." });
    const checked = checkUpload(mimeType, name);
    if (checked.error) return response.status(checked.status).json({ error: checked.error });
    if (target.extension !== checked.extension && !(mimeType === "image/jpeg" && target.extension === ".jpeg")) {
      return response.status(415).json({ error: "The filename extension does not match Content-Type." });
    }
    if (database.prepare("SELECT 1 FROM media_files WHERE storage_name = ?").get(target.storageName)) {
      return response.status(409).json({ error: "This upload was already saved." });
    }
    const file = await mediaStore.inspect(target.storageName);
    if (!file) return response.status(404).json({ error: "The upload did not arrive. Try again." });
    if (file.size < 1 || file.size > maximumDirectUploadBytes || !mediaSignatureMatches(mimeType, file.start)) {
      mediaStore.remove(target.storageName);
      return response.status(415).json({ error: "The file signature does not match Content-Type." });
    }
    response.status(201).json({ media: mediaById(saveMediaRow(request.authenticatedLocalUserId, name, mimeType, file.size, target.storageName, pictureSize(mimeType, request.body.width, request.body.height))) });
  });

  // A bucket takes a big file in parts of 5 MB (server/media-store.mjs): the browser sends several at a time, and a part that
  // fails is sent again on its own. The same checks as for a single upload apply to the name, the type and the size.
  if (typeof mediaStore.startMultipart === "function") {
    const started = new Map();
    /** Where this account may upload, and the type and size of what it sends, or null. */
    const partsTarget = (request) => {
      const { pathname, contentType, size, uploadId } = request.body ?? {};
      const target = uploadPath(request, pathname);
      const typeFits = Boolean(target) && [...allowedMediaTypes].some(([type, extension]) => type === contentType && (extension === target.extension || (extension === ".jpg" && target.extension === ".jpeg")));
      if (!typeFits || !Number.isSafeInteger(size) || size < 1 || size > maximumDirectUploadBytes) return null;
      if (uploadId !== undefined && !(typeof uploadId === "string" && /^[\w.~+=/-]{8,500}$/.test(uploadId))) return null;
      return { ...target, contentType, size, uploadId };
    };
    const refused = (response) => response.status(400).json({ error: "This upload is not allowed." });
    const numbersOf = (size) => partSizes(size).map((_, index) => index + 1);

    app.post("/api/media/multipart", async (request, response) => {
      const target = partsTarget(request);
      if (!target || target.uploadId) return refused(response);
      if (!(await multipartAllowed())) return response.status(501).json({ error: "Uploads in parts are not available on this server.", code: "multipart_unavailable" });
      const owner = request.authenticatedLocalUserId;
      const recent = (started.get(owner) ?? []).filter((at) => at > Date.now() - 3_600_000);
      if (recent.length >= 40) return response.status(429).json({ error: "Too many uploads were started. Try again in a while." });
      if (started.size > 5000) started.clear();
      started.set(owner, [...recent, Date.now()]);
      const uploadId = await mediaStore.startMultipart(target.storageName, target.contentType);
      response.json({ uploadId, partBytes: mediaStore.partBytes, parts: await mediaStore.partLinks(target.storageName, uploadId, target.size, numbersOf(target.size)) });
    });

    // After a lost connection: which parts the bucket already has, and fresh links for the others.
    app.post("/api/media/multipart/resume", async (request, response) => {
      const target = partsTarget(request);
      if (!target?.uploadId) return refused(response);
      const held = await mediaStore.listParts(target.storageName, target.uploadId);
      if (!held) return response.status(404).json({ error: "This upload is no longer open. Start it again." });
      const sizes = partSizes(target.size);
      const done = held.filter(({ number, size }) => size === sizes[number - 1]).map(({ number }) => number);
      const missing = numbersOf(target.size).filter((number) => !done.includes(number));
      response.json({ done, parts: await mediaStore.partLinks(target.storageName, target.uploadId, target.size, missing) });
    });

    app.post("/api/media/multipart/complete", async (request, response) => {
      const target = partsTarget(request);
      if (!target?.uploadId) return refused(response);
      const held = await mediaStore.listParts(target.storageName, target.uploadId);
      if (!held) return response.status(404).json({ error: "This upload is no longer open. Start it again." });
      const sizes = partSizes(target.size);
      const missing = sizes.map((_, index) => index + 1).filter((number) => !held.some((part) => part.number === number && part.size === sizes[number - 1]));
      if (missing.length || held.length !== sizes.length) return response.status(409).json({ error: "Some parts have not arrived yet.", missing });
      await mediaStore.completeMultipart(target.storageName, target.uploadId, held);
      response.json({ pathname: request.body.pathname });
    });

    app.post("/api/media/multipart/abort", async (request, response) => {
      const target = partsTarget(request);
      if (!target?.uploadId) return refused(response);
      await mediaStore.abortMultipart(target.storageName, target.uploadId).catch((error) => console.warn("Could not abort an upload:", error));
      response.json({ aborted: true });
    });
  }
}

function maySeePhoto(mediaId, viewerId) {
  const ownerId = account.avatarOwner(mediaId);
  return Boolean(ownerId) && features.allows(ownerId, viewerId, "photo");
}

app.get("/api/media/:mediaId", async (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const media = database.prepare("SELECT * FROM media_files WHERE id = ?").get(request.params.mediaId);
  if (!media) return response.status(404).json({ error: "Media file not found." });
  // A view-once photo opens with the pass of one look and in no other way, not even for the one who sent it.
  const viewOnce = Number(media.view_once) > 0;
  if (viewOnce && !(isValidUser(userId) && once.allows(media.id, userId, request.query.once))) return response.status(403).json({ error: "This photo could be opened once." });
  // Each check asks the database something, and a far-away database makes each question slow: ask the likeliest first and stop at the first yes.
  const isPublicPostMedia = () => isValidUser(userId) && Boolean(database.prepare("SELECT 1 FROM posts WHERE media_id = ? UNION SELECT 1 FROM post_media WHERE media_id = ?").get(media.id, media.id)) && canSeePosts(media.owner_id, userId);
  const isConnectedStoryMedia = () => userId &&
    database.prepare("SELECT author_id AS authorId, audience FROM stories WHERE media_id = ? AND expires_at > ?").all(media.id, new Date().toISOString())
      .some((story) => groups.areFriends(media.owner_id, userId) && !features.blockBetween(story.authorId, userId) && features.canSeeStory(story.authorId, userId, story.audience));
  const mayRead = viewOnce || media.owner_id === userId ||
    (media.recipient_id === userId && isConnected(media.owner_id, userId)) ||
    (media.recipient_id && groups.isMember(media.recipient_id, userId)) ||
    isPublicPostMedia() || isConnectedStoryMedia() || (isValidUser(userId) && (maySeePhoto(media.id, userId) || wearsPhoto(`photo-${media.id}`, userId))) ||
    // What was reported is looked at by the admin, also when the account is private.
    (admin.isAdmin(userId) && admin.inReportedPost(media.id));
  if (!mayRead) return response.status(403).json({ error: "This file is not shared with this account." });
  // ?h=240, 480 or 720 asks for a lighter copy of a video and ?h=0 for one still picture of it (server/renditions.mjs);
  // ?w=160, 480 or 1080 asks for a smaller copy of a photo (server/photos.mjs).
  // A copy that is not there is answered with the original, and a missing still with 404.
  const whole = request.query.download === "1";
  const wish = whole ? undefined : request.query.h;
  const isVideo = media.mime_type.startsWith("video/");
  const copy = wish !== undefined ? renditions.copyFor(media, wish) : !whole && request.query.w !== undefined ? await photos.copyFor(media, request.query.w) : null;
  if (wish === "0" && !copy) {
    response.setHeader("Cache-Control", "private, max-age=120");
    return response.status(404).json({ error: "There is no picture of this file yet." });
  }
  const [storedName, storedBytes, storedType] = copy
    ? [copy.name, copy.bytes ?? copy.body?.length, !isVideo ? "image/webp" : wish === "0" ? "image/jpeg" : "video/mp4"]
    : [media.storage_name, media.byte_size, media.mime_type];
  // A file never changes once it is uploaded, so the browser may keep its own copy, and a video that is watched again or
  // moved forward goes on from the parts it already has: for those the browser needs a name for the exact bytes (ETag).
  // The original sent in place of a copy that is still being made is kept for a few minutes only.
  const tag = `"${copy && !isVideo ? `${media.id}-w${request.query.w}` : storedName}"`;
  const keepFor = viewOnce ? "private, no-store" : wish !== undefined && !copy ? "private, max-age=300" : "private, max-age=604800, immutable";
  if (request.get("if-none-match") === tag) {
    response.setHeader("ETag", tag);
    response.setHeader("Cache-Control", keepFor);
    return response.status(304).end();
  }
  const range = request.get("if-range") && request.get("if-range") !== tag ? undefined : request.headers.range;
  // A file too big for one answer of a function (about 4.5 MB) is fetched by the browser from the store itself, through a link
  // that is signed for this file and expires. The browser may use the same link again while it is sure to work.
  // Smaller ones come through here: a bucket gives a browser six lines at most, and videos keep theirs open.
  // A sealed file comes through here in pieces that the page asks for: the page has to read its bytes, which another address may not allow.
  if (typeof mediaStore.urlFor === "function" && !copy?.body && storedBytes > largeFileBytes && media.mime_type !== sealedType) {
    const link = await mediaStore.urlFor(storedName);
    if (link) {
      response.setHeader("Cache-Control", viewOnce || wish !== undefined && !copy ? "private, no-store" : `private, max-age=${link.seconds}`);
      return response.redirect(302, link.url);
    }
  }
  const file = copy?.body ? { status: 200, headers: { "Content-Length": copy.body.length }, body: copy.body } : await mediaStore.open(storedName, range);
  if (!file) return response.status(404).json({ error: "This file is no longer available." });
  response.status(file.status);
  response.setHeader("Content-Type", storedType);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("ETag", tag);
  response.setHeader("Cache-Control", keepFor);
  for (const [name, value] of Object.entries(file.headers)) response.setHeader(name, value);
  const asciiName = media.original_name.replace(/[^ -~]/g, "_").replace(/["\\]/g, "_");
  const encodedName = encodeURIComponent(media.original_name).replace(/'/g, "%27");
  response.setHeader("Content-Disposition", `${inlineMedia.test(media.mime_type) && request.query.download !== "1" ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`);
  if (Buffer.isBuffer(file.body)) return response.send(file.body);
  await pipeline(file.body, response).catch((error) => {
    // The browser stopped reading, e.g. while seeking or when the player was closed.
    if (!["ERR_STREAM_PREMATURE_CLOSE", "ERR_STREAM_UNABLE_TO_PIPE"].includes(error.code)) throw error;
  });
});

// Where the server cannot make lighter copies of videos (a Vercel function has no ffmpeg), the phone that sent the video makes
// them after the upload and brings them here: ?h=240 or 480 for a video, ?h=0 for one picture of it.
app.put("/api/media/:mediaId/copy", express.raw({ type: () => true, limit: largeFileBytes }), async (request, response) => {
  const media = database.prepare("SELECT * FROM media_files WHERE id = ?").get(request.params.mediaId);
  if (!media || media.owner_id !== request.authenticatedLocalUserId) return response.status(404).json({ error: "Media file not found." });
  const height = Number(request.query.h);
  const type = height === 0 ? "image/jpeg" : "video/mp4";
  if (renditions.canMake || !media.mime_type.startsWith("video/") || !["0", "240", "480"].includes(request.query.h)) return response.status(409).json({ error: "This copy is not needed." });
  if (!Buffer.isBuffer(request.body) || request.body.length < 200 || request.body.length >= Number(media.byte_size) || !mediaSignatureMatches(type, request.body)) return response.status(415).json({ error: "This copy cannot be used." });
  response.status(201).json({ kept: await renditions.add(media, height, request.body, type) });
});

app.delete("/api/media/:mediaId", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const media = database.prepare("SELECT id FROM media_files WHERE id = ? AND owner_id = ?").get(request.params.mediaId, userId);
  if (!media) return response.status(404).json({ error: "Media file not found for this account." });
  if (mediaIsReferenced(media.id)) return response.status(409).json({ error: "This file is still attached to saved content." });
  removeMedia(media.id, userId);
  response.json({ deleted: true });
});

function notifyPost(postId, actorId, type) {
  const post = database.prepare("SELECT author_id AS authorId FROM posts WHERE id = ?").get(postId);
  if (!post) return;
  const followers = database.prepare("SELECT follower_id AS id FROM follows WHERE followee_id = ? AND status = 'accepted'").all(post.authorId);
  emitUserChange([post.authorId, actorId, ...followers.map((row) => row.id)], type, { postId, actorId, actorName: userById.get(actorId)?.name ?? "", authorId: post.authorId });
}

/** Older posts, a page at a time: ?before= and ?beforeId= name the last one that is shown, ?authorId= keeps to one person. ?postId= brings one post. */
app.get("/api/feed", (request, response) => {
  const text = (name) => typeof request.query[name] === "string" ? request.query[name] : "";
  const [userId, before, beforeId, authorId, postId] = ["userId", "before", "beforeId", "authorId", "postId"].map(text);
  if (!isValidUser(userId) || (!postId && !Number.isFinite(Date.parse(before)))) return response.status(400).json({ error: "A valid account and time are required." });
  const size = 40;
  const rows = postId ? database.prepare(`${feedSelect} WHERE posts.id = ?`).all(userId, userId, userId, postId) : database.prepare(`${feedSelect} WHERE (posts.created_at < ? OR (posts.created_at = ? AND posts.id < ?))${authorId ? " AND posts.author_id = ?" : ""} ORDER BY posts.created_at DESC, posts.id DESC LIMIT ${size + 1}`)
    .all(userId, userId, userId, before, before, beforeId, ...(authorId ? [authorId] : []));
  const page = rows.slice(0, size);
  const last = page.at(-1);
  // Where to go on, also when every post of this page is one this person may not see.
  response.json({ posts: postsFor(userId, page), next: rows.length > size ? { before: last.createdAt, beforeId: last.id } : null });
});
/** Rows of `feedSelect` as the app reads them, without those this person may not see. */
function postsFor(userId, rows) {
  const allowed = new Map();
  const maySee = (id) => { if (!allowed.has(id)) allowed.set(id, canSeePosts(id, userId)); return allowed.get(id); };
  const shown = rows.filter((post) => maySee(post.authorId));
  const galleryRows = rowsFor(galleryQuery, shown.map((post) => post.id));
  const ids = [...new Set([...shown, ...galleryRows].map((row) => row.mediaId).filter(Boolean))];
  prepared = { media: new Map(rowsFor(mediaSql, ids).map((row) => [row.id, row])) };
  try {
    const galleries = galleriesOf(galleryRows);
    return shown.map((post) => publicPost(post, userId, galleries, post.authorId === userId ? "self" : groups.areFriends(post.authorId, userId) ? "connected" : "available"));
  } finally {
    prepared = null;
  }
}

// The History page (src/components/Pages/HistoryPage.tsx). Each list is what follows `feedSelect`; "mine" takes the account's id.
const filmsOnly = "JOIN media_files AS film ON film.id = posts.media_id AND film.mime_type LIKE 'video/%'";
const mine = (table) => `JOIN ${table} AS kept ON kept.post_id = posts.id AND kept.user_id = ?`;
const hearts = "(SELECT COUNT(*) FROM post_likes WHERE post_id = posts.id)";
const historyLists = {
  watched: { tail: `${mine("watched_posts")} ORDER BY kept.created_at DESC, posts.id DESC`, own: true },
  saved: { tail: `${mine("saved_posts")} ORDER BY kept.created_at DESC, posts.id DESC`, own: true },
  liked: { tail: `${filmsOnly} ${mine("post_likes")} ORDER BY kept.created_at DESC, posts.id DESC`, own: true },
  top: { tail: `${filmsOnly} WHERE ${hearts} > 0 ORDER BY ${hearts} DESC, posts.created_at DESC, posts.id DESC` },
};
const historyPage = 60;
app.get("/api/history", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const { list } = request.query;
  const from = Math.max(0, Math.trunc(Number(request.query.from)) || 0);
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  let rows;
  if (list === "interested" || list === "notInterested") {
    // Kept with the account's other lists, the latest at the end.
    const ids = features.extrasOf(userId)[list].toReversed().slice(from, from + historyPage + 1);
    const byId = new Map(ids.length ? database.prepare(`${feedSelect} WHERE posts.id IN (${ids.map(() => "?").join(", ")})`).all(userId, userId, userId, ...ids).map((post) => [post.id, post]) : []);
    rows = ids.map((id) => byId.get(id) ?? null);
  } else {
    const wanted = Object.hasOwn(historyLists, String(list)) ? historyLists[list] : null;
    if (!wanted) return response.status(400).json({ error: "This list is not known." });
    rows = database.prepare(`${feedSelect} ${wanted.tail} LIMIT ${historyPage + 1} OFFSET ?`).all(userId, userId, userId, ...(wanted.own ? [userId] : []), from);
  }
  response.json({ posts: postsFor(userId, rows.slice(0, historyPage).filter(Boolean)), next: rows.length > historyPage ? from + historyPage : null });
});
/** Videos this person has just watched; the app sends a few at a time. */
app.post("/api/history", (request, response) => {
  const { userId } = request.body;
  const postIds = [...new Set(Array.isArray(request.body.postIds) ? request.body.postIds.filter((id) => typeof id === "string" && id.length < 80) : [])].slice(0, 50);
  if (!isValidUser(userId) || !postIds.length) return response.status(400).json({ error: "A valid account and posts are required." });
  const known = new Set(rowsFor("SELECT id FROM posts WHERE id IN (?)", postIds).map(({ id }) => id));
  const now = Date.now();
  const keep = database.prepare(`
    INSERT INTO watched_posts (user_id, post_id, created_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id, post_id) DO UPDATE SET created_at = excluded.created_at
  `);
  // One millisecond apart, in the order they were watched.
  postIds.filter((id) => known.has(id)).forEach((id, at) => keep.run(userId, id, new Date(now + at).toISOString()));
  // The last 2,000 are kept.
  database.prepare("DELETE FROM watched_posts WHERE user_id = ? AND created_at < (SELECT created_at FROM watched_posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 1 OFFSET 1999)").run(userId, userId);
  response.json({ saved: true });
});
/** Clears what was watched, or takes one post out of it. */
app.delete("/api/history", (request, response) => {
  const { userId, postId } = request.query;
  if (typeof userId !== "string" || !isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  if (typeof postId === "string" && postId) database.prepare("DELETE FROM watched_posts WHERE user_id = ? AND post_id = ?").run(userId, postId);
  else database.prepare("DELETE FROM watched_posts WHERE user_id = ?").run(userId);
  response.json({ cleared: true });
});

/** The people named with @username in a text, who may see the post and are not its writer. */
function tellMentioned(text, actorId, postId, commentId = "") {
  const names = [...new Set([...text.matchAll(/(?<![\p{L}\p{N}@._])@([\p{L}\p{M}\p{N}._]{1,30})/gu)].map(([, name]) => name.toLowerCase().replace(/\.+$/, "")))].slice(0, 10);
  if (!names.length) return;
  const post = database.prepare("SELECT author_id AS authorId FROM posts WHERE id = ?").get(postId);
  const now = new Date().toISOString();
  for (const { userId } of rowsFor("SELECT user_id AS userId FROM profiles WHERE username IN (?)", names)) {
    if (userId === actorId || !canSeePosts(post.authorId, userId) || features.hasBlocked(userId, actorId)) continue;
    const { changes } = database.prepare("INSERT OR IGNORE INTO post_mentions (post_id, comment_id, user_id, actor_id, created_at) VALUES (?, ?, ?, ?, ?)").run(postId, commentId, userId, actorId, now);
    if (!changes) continue;
    const actorName = userById.get(actorId)?.name ?? "";
    emitUserChange([userId], "feed:mention", { postId, actorId, actorName, authorId: userId });
    account.notify(userId, "comments", { title: actorName || "INChat", body: commentId ? "mentioned you in a comment." : "mentioned you in a post.", tag: `mention-${postId}`, url: "/?open=notifications" });
  }
}

app.post("/api/feed", (request, response) => {
  const { userId } = request.body;
  const kind = request.body.kind ?? "post";
  const caption = typeof request.body.caption === "string" ? request.body.caption.trim() : "";
  // A post may have up to ten photos; a reel has its one video.
  const mediaIds = Array.isArray(request.body.mediaIds) ? request.body.mediaIds : typeof request.body.mediaId === "string" ? [request.body.mediaId] : [];
  if (!isValidUser(userId) || !["post", "reel"].includes(kind) || (!caption && !mediaIds.length) || caption.length > 2000) {
    return response.status(400).json({ error: "A valid account, post or reel, and caption or media are required." });
  }
  if (mediaIds.length > (kind === "post" ? 10 : 1) || new Set(mediaIds).size !== mediaIds.length || mediaIds.some((id) => typeof id !== "string")) return response.status(400).json({ error: "A post can have up to 10 photos." });
  const files = mediaIds.length ? rowsFor("SELECT id, mime_type AS type, owner_id AS ownerId FROM media_files WHERE id IN (?)", mediaIds).filter((file) => file.ownerId === userId) : [];
  if (files.length !== mediaIds.length) return response.status(404).json({ error: "The attached media file was not found for this account." });
  if (mediaIds.length > 1 && files.some((file) => !file.type.startsWith("image/"))) return response.status(400).json({ error: "Only photos can be shared together in one post." });
  const [mediaId = null] = mediaIds;
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  database.prepare("INSERT INTO posts (id, author_id, kind, body, media_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, userId, kind, caption, mediaId, createdAt);
  if (mediaIds.length > 1) mediaIds.forEach((item, place) => database.prepare("INSERT INTO post_media (post_id, place, media_id) VALUES (?, ?, ?)").run(id, place, item));
  emitUserChange([userId], "feed", { postId: id });
  tellMentioned(caption, userId, id);
  const authorName = userById.get(userId).name;
  response.status(201).json({ post: publicPost({ id, authorId: userId, authorName, kind, body: caption, mediaId, createdAt, likeCount: 0, commentCount: 0, repostCount: 0 }, userId, new Map([[id, mediaIds]]), "self") });
});

app.patch("/api/feed/:postId", (request, response) => {
  const userId = typeof request.body.userId === "string" ? request.body.userId : "";
  const caption = typeof request.body.caption === "string" ? request.body.caption.trim() : "";
  if (!isValidUser(userId) || caption.length > 2000) return response.status(400).json({ error: "A valid account and caption (maximum 2,000 characters) are required." });
  const post = database.prepare("SELECT media_id AS mediaId FROM posts WHERE id = ? AND author_id = ?").get(request.params.postId, userId);
  if (!post) return response.status(404).json({ error: "Post not found for this account." });
  if (!caption && !post.mediaId) return response.status(400).json({ error: "A text-only post needs a caption." });
  database.prepare("UPDATE posts SET body = ? WHERE id = ? AND author_id = ?").run(caption, request.params.postId, userId);
  emitUserChange([userId], "feed", { postId: request.params.postId, action: "caption-updated" });
  response.json({ updated: true, caption });
});

app.post("/api/feed/:postId/like", (request, response) => {
  const { userId } = request.body;
  const post = database.prepare("SELECT id FROM posts WHERE id = ?").get(request.params.postId);
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  if (!post || !canSeePost(post.id, userId)) return response.status(404).json({ error: "Post not found." });
  database.prepare("INSERT OR IGNORE INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)")
    .run(post.id, userId, new Date().toISOString());
  notifyPost(post.id, userId, "feed:like");
  response.json({ liked: true });
});

app.delete("/api/feed/:postId/like", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  if (!database.prepare("SELECT 1 FROM posts WHERE id = ?").get(request.params.postId)) return response.status(404).json({ error: "Post not found." });
  database.prepare("DELETE FROM post_likes WHERE post_id = ? AND user_id = ?").run(request.params.postId, userId);
  response.json({ liked: false });
});

app.post("/api/feed/:postId/comments", (request, response) => {
  const { userId } = request.body;
  const parentId = typeof request.body.parentId === "string" ? request.body.parentId : null;
  const body = typeof request.body.body === "string"
    ? request.body.body.trim()
    : typeof request.body.text === "string" ? request.body.text.trim() : "";
  if (!isValidUser(userId) || !body || body.length > 1000) return response.status(400).json({ error: "A valid account and comment text (maximum 1,000 characters) are required." });
  if (!canSeePost(request.params.postId, userId)) return response.status(404).json({ error: "Post not found." });
  if (parentId && !database.prepare("SELECT 1 FROM post_comments WHERE id = ? AND post_id = ?").get(parentId, request.params.postId)) {
    return response.status(404).json({ error: "Reply target not found on this post." });
  }
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  database.prepare("INSERT INTO post_comments (id, post_id, author_id, parent_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, request.params.postId, userId, parentId, body, createdAt);
  notifyPost(request.params.postId, userId, "feed:comment");
  tellMentioned(body, userId, request.params.postId, id);
  response.status(201).json({ comment: { id, postId: request.params.postId, authorId: userId, authorName: userById.get(userId).name, parentId, body, text: body, createdAt, time: displayTime(createdAt) } });
});

/** The people this account has blocked, and those who have blocked it. Takes the account's id twice. */
const blockedEitherWay = "SELECT blocked_id FROM blocks WHERE user_id = ? UNION SELECT user_id FROM blocks WHERE blocked_id = ?";

/** A comment goes with its replies, for its writer and for the owner of the post. */
app.delete("/api/feed/:postId/comments/:commentId", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const { postId, commentId } = request.params;
  const found = database.prepare(`
    SELECT post_comments.author_id AS writerId, posts.author_id AS ownerId FROM post_comments JOIN posts ON posts.id = post_comments.post_id
    WHERE post_comments.id = ? AND posts.id = ?
  `).get(commentId, postId);
  if (!isValidUser(userId) || !found || ![found.writerId, found.ownerId].includes(userId)) return response.status(404).json({ error: "Comment not found for this account." });
  database.prepare("DELETE FROM post_comments WHERE id = ?").run(commentId);
  notifyPost(postId, userId, "feed");
  response.json({ deleted: true });
});

app.get("/api/feed/:postId/comments", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  if (!canSeePost(request.params.postId, userId)) return response.status(404).json({ error: "Post not found." });
  const comments = database.prepare(`
    SELECT comments.id, comments.author_id AS authorId, users.name AS authorName,
      comments.parent_id AS parentId, comments.body, comments.created_at AS createdAt
    FROM post_comments AS comments JOIN users ON users.id = comments.author_id
    WHERE comments.post_id = ? AND comments.author_id NOT IN (${blockedEitherWay})
    ORDER BY comments.created_at DESC, comments.id DESC LIMIT 500
  `).all(request.params.postId, userId, userId).reverse().map((comment) => ({
    ...comment,
    text: comment.body,
    time: displayTime(comment.createdAt),
  }));
  response.json({ comments });
});

for (const [action, table] of [["repost", "post_reposts"], ["save", "saved_posts"]]) {
  app.post(`/api/feed/:postId/${action}`, (request, response) => {
    const { userId } = request.body;
    if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
    if (!canSeePost(request.params.postId, userId)) return response.status(404).json({ error: "Post not found." });
    database.prepare(`INSERT OR IGNORE INTO ${table} (post_id, user_id, created_at) VALUES (?, ?, ?)`)
      .run(request.params.postId, userId, new Date().toISOString());
    notifyPost(request.params.postId, userId, `feed:${action}`);
    response.json({ [action === "save" ? "saved" : "reposted"]: true });
  });
  app.delete(`/api/feed/:postId/${action}`, (request, response) => {
    const userId = typeof request.query.userId === "string" ? request.query.userId : "";
    if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
    if (!database.prepare("SELECT 1 FROM posts WHERE id = ?").get(request.params.postId)) return response.status(404).json({ error: "Post not found." });
    database.prepare(`DELETE FROM ${table} WHERE post_id = ? AND user_id = ?`).run(request.params.postId, userId);
    response.json({ [action === "save" ? "saved" : "reposted"]: false });
  });
}

// Likes, comments, replies, reposts and follows that other people did on this account's content.
app.get("/api/notifications", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? (typeof request.query.userId === "string" ? request.query.userId : "");
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  const reactionsOf = (table) => [`
    SELECT ${table}.user_id AS actorId, users.name AS actorName, posts.id AS postId, posts.kind AS postKind,
      posts.media_id AS mediaId, posts.body AS caption, ${table}.created_at AS createdAt
    FROM ${table} JOIN posts ON posts.id = ${table}.post_id JOIN users ON users.id = ${table}.user_id
    WHERE posts.author_id = ? AND ${table}.user_id != ?
    ORDER BY ${table}.created_at DESC LIMIT 100
  `, [userId, userId]];
  // All five lists in one trip to the database, then the pictures of the 150 that are shown in a second.
  const first = readRound({
    blocked: [["SELECT blocked_id AS id FROM blocks WHERE user_id = ? UNION SELECT user_id AS id FROM blocks WHERE blocked_id = ?", [userId, userId]]],
    likes: [reactionsOf("post_likes")],
    reposts: [reactionsOf("post_reposts")],
    comments: [[`
      SELECT notes.id AS commentId, notes.author_id AS actorId, users.name AS actorName, posts.id AS postId, posts.kind AS postKind,
        posts.media_id AS mediaId, posts.body AS caption, notes.body AS text, notes.created_at AS createdAt,
        parents.author_id AS parentAuthorId
      FROM post_comments AS notes JOIN posts ON posts.id = notes.post_id JOIN users ON users.id = notes.author_id
        LEFT JOIN post_comments AS parents ON parents.id = notes.parent_id
      WHERE (posts.author_id = ? OR parents.author_id = ?) AND notes.author_id != ?
      ORDER BY notes.created_at DESC LIMIT 100
    `, [userId, userId, userId]]],
    mentions: [[`
      SELECT post_mentions.actor_id AS actorId, users.name AS actorName, posts.id AS postId, posts.kind AS postKind, posts.media_id AS mediaId,
        posts.body AS caption, post_comments.id AS commentId, COALESCE(post_comments.body, posts.body) AS text, post_mentions.created_at AS createdAt
      FROM post_mentions JOIN posts ON posts.id = post_mentions.post_id JOIN users ON users.id = post_mentions.actor_id
        LEFT JOIN post_comments ON post_comments.id = post_mentions.comment_id
      WHERE post_mentions.user_id = ? AND (post_mentions.comment_id = '' OR post_comments.id IS NOT NULL)
      ORDER BY post_mentions.created_at DESC LIMIT 100
    `, [userId]]],
    follows: [[`
      SELECT follows.follower_id AS actorId, users.name AS actorName, COALESCE(follows.handled_at, follows.created_at) AS createdAt
      FROM follows JOIN users ON users.id = follows.follower_id
      WHERE follows.followee_id = ? AND follows.status = 'accepted'
      ORDER BY createdAt DESC LIMIT 100
    `, [userId]]],
    accepted: [[`
      SELECT requests.recipient_id AS actorId, users.name AS actorName, requests.handled_at AS createdAt
      FROM connection_requests AS requests JOIN users ON users.id = requests.recipient_id
      WHERE requests.sender_id = ? AND requests.status = 'accepted' AND requests.handled_at IS NOT NULL
      ORDER BY requests.handled_at DESC LIMIT 50
    `, [userId]]],
  });
  const hidden = new Set(first.blocked.map((row) => row.id));
  // Someone who is named in a comment on their own post reads it once, as a mention.
  const named = new Set(first.mentions.map((row) => row.commentId).filter(Boolean));
  first.comments = first.comments.filter((row) => !named.has(row.commentId));
  const listed = [
    ...first.mentions.map(({ commentId, ...row }) => ({ ...row, ...(commentId ? { commentId } : {}), type: "mention" })),
    ...first.likes.map((row) => ({ ...row, type: "like" })),
    ...first.reposts.map((row) => ({ ...row, type: "repost" })),
    ...first.comments.map(({ parentAuthorId, ...row }) => ({ ...row, type: parentAuthorId === userId ? "reply" : "comment" })),
    ...first.follows.map((row) => ({ ...row, type: "follow" })),
    ...first.accepted.map((row) => ({ ...row, type: "accepted" })),
  ].filter((row) => !hidden.has(row.actorId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 150);
  const files = new Map(readRound({ media: chunked(mediaSql, [...new Set(listed.map((item) => item.mediaId).filter(Boolean))]) }).media.map((row) => [row.id, row]));
  const items = listed.map(({ mediaId, ...item }) => ({
    id: `${item.type}:${item.commentId ?? item.postId ?? ""}:${item.actorId}`,
    ...item,
    media: mediaId && files.has(mediaId) ? publicMedia(files.get(mediaId), userId) : null,
  }));
  response.json({ items });
});

// Counts and lists for a profile header. Lists stay hidden while a private account is not followed.
app.get("/api/profiles/:profileId", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? (typeof request.query.userId === "string" ? request.query.userId : "");
  const profileId = request.params.profileId;
  if (!isValidUser(userId) || !isValidUser(profileId)) return response.status(404).json({ error: "This profile is not available." });
  const people = (select, where) => [`
    SELECT users.id, users.name FROM follows JOIN users ON users.id = follows.${select}
    WHERE follows.${where} = ? AND follows.status = 'accepted' ORDER BY users.name COLLATE NOCASE LIMIT 500
  `, [profileId]];
  const privacy = features.privacyOf(profileId);
  const visible = canSeePosts(profileId, userId, privacy);
  // The lists and the count are independent of each other: one trip to the database for all of them.
  const [followers, following, [{ count }], [channel], reposts] = readMany([
    people("follower_id", "followee_id"),
    people("followee_id", "follower_id"),
    ["SELECT COUNT(*) AS count FROM posts WHERE author_id = ?", [profileId]],
    ["SELECT channel_title AS title, channel_url AS url FROM profiles WHERE user_id = ?", [profileId]],
    ...(visible ? [["SELECT post_id AS id FROM post_reposts WHERE user_id = ? ORDER BY created_at DESC LIMIT 100", [profileId]]] : []),
  ]);
  response.json({
    posts: Number(count),
    followerCount: followers.length,
    followingCount: following.length,
    followers: visible ? followers : [],
    following: visible ? following : [],
    repostedIds: visible ? (reposts ?? []).map((row) => row.id) : [],
    private: privacy.privateAccount === true,
    visible,
    ...account.channelOf(profileId, userId, channel),
  });
});

app.delete("/api/feed/:postId", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const post = database.prepare("SELECT media_id AS mediaId FROM posts WHERE id = ? AND author_id = ?").get(request.params.postId, userId);
  if (!post) return response.status(404).json({ error: "Post not found for this account." });
  removePost(request.params.postId, userId, post.mediaId);
  emitUserChange([userId], "feed", { postId: request.params.postId });
  response.json({ deleted: true });
});
/** Takes a post away with its files, as far as nothing else shows them. */
function removePost(postId, authorId, mediaId) {
  const files = new Set([mediaId, ...database.prepare("SELECT media_id AS mediaId FROM post_media WHERE post_id = ?").all(postId).map((row) => row.mediaId)].filter(Boolean));
  database.prepare("DELETE FROM posts WHERE id = ?").run(postId);
  for (const file of files) cleanupMediaIfUnreferenced(file, authorId);
}
admin.register({
  app,
  known: (id) => isValidUser(id) && !groups.groupOf(id),
  blocked: (first, second) => groups.hasBlocked(first, second) || groups.hasBlocked(second, first),
  isPrivate: (id) => features.privacyOf(id).privateAccount,
  canSeePosts: (authorId, viewerId) => canSeePosts(authorId, viewerId),
  mediaById: (mediaId, viewerId) => mediaById(mediaId, viewerId),
  removePost,
  emitUserChange: (...args) => emitUserChange(...args),
  emitConnectionChanged: (...args) => emitConnectionChanged(...args),
  shutOut: (userId) => {
    for (const [callId, call] of [...activeCalls.entries()]) if ([call.callerId, call.recipientId].includes(userId)) finishCall(callId, "failed");
    realtime?.changeTopic(userId);
    io.in(`user:${userId}`).disconnectSockets(true);
  },
});

app.post("/api/updates", (request, response) => {
  const { userId } = request.body;
  const body = typeof request.body.body === "string"
    ? request.body.body.trim()
    : typeof request.body.caption === "string" ? request.body.caption.trim() : "";
  const mediaId = typeof request.body.mediaId === "string" ? request.body.mediaId : null;
  if (!isValidUser(userId) || (!body && !mediaId) || body.length > 1000) return response.status(400).json({ error: "A valid account and story text or media are required (text maximum 1,000 characters)." });
  if (mediaId && !database.prepare("SELECT 1 FROM media_files WHERE id = ? AND owner_id = ?").get(mediaId, userId)) return response.status(404).json({ error: "The attached media file was not found for this account." });
  const id = randomUUID();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000);
  const audience = request.body.audience === "close" ? "close" : "all";
  database.prepare("INSERT INTO stories (id, author_id, body, media_id, created_at, expires_at, audience) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, userId, body, mediaId, createdAt.toISOString(), expiresAt.toISOString(), audience);
  // Only the author sees the archive; media is not kept after the story ends.
  database.prepare("INSERT INTO story_archive (id, author_id, body, had_media, audience, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, userId, body, mediaId ? 1 : 0, audience, createdAt.toISOString());
  emitUserChange([userId, ...connectionsOf(userId).filter((viewerId) => features.canSeeStory(userId, viewerId, audience))], "updates", { updateId: id });
  response.status(201).json({ update: { id, authorId: userId, authorName: userById.get(userId).name, initials: initials(userById.get(userId).name), connectionStatus: "self", body, caption: body, media: mediaId ? mediaById(mediaId) : null, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() } });
});

app.post("/api/updates/:id/view", (request, response) => {
  const viewerId = request.authenticatedLocalUserId;
  const story = database.prepare("SELECT author_id AS authorId, audience FROM stories WHERE id = ? AND expires_at > ?")
    .get(request.params.id, new Date().toISOString());
  if (!story) return response.status(404).json({ error: "This story has expired or does not exist." });
  if (story.authorId === viewerId) return response.json({ viewed: false });
  if (!groups.areFriends(story.authorId, viewerId) || !features.canSeeStory(story.authorId, viewerId, story.audience)) return response.status(403).json({ error: "Only an accepted connection can view this story." });
  database.prepare(`
    INSERT INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)
    ON CONFLICT (story_id, viewer_id) DO NOTHING
  `).run(request.params.id, viewerId, new Date().toISOString());
  response.json({ viewed: true });
});

app.get("/api/updates/archive", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? (typeof request.query.userId === "string" ? request.query.userId : "");
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid account is required." });
  const stories = database.prepare(`
    SELECT id, body, had_media AS hadMedia, audience, created_at AS createdAt FROM story_archive
    WHERE author_id = ? ORDER BY created_at DESC LIMIT 300
  `).all(userId).map((story) => ({ ...story, hadMedia: Boolean(story.hadMedia) }));
  response.json({ stories });
});

app.delete("/api/updates/archive/:id", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? (typeof request.query.userId === "string" ? request.query.userId : "");
  const result = database.prepare("DELETE FROM story_archive WHERE id = ? AND author_id = ?").run(request.params.id, userId);
  if (!Number(result?.changes)) return response.status(404).json({ error: "This story is not in your archive." });
  response.json({ deleted: true });
});

app.delete("/api/updates/:id", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const story = database.prepare("SELECT media_id AS mediaId FROM stories WHERE id = ? AND author_id = ?").get(request.params.id, userId);
  if (!story) return response.status(404).json({ error: "Story not found for this account." });
  database.prepare("DELETE FROM stories WHERE id = ?").run(request.params.id);
  if (story.mediaId) cleanupMediaIfUnreferenced(story.mediaId, userId);
  emitUserChange([userId, ...connectionsOf(userId)], "updates", { updateId: request.params.id });
  response.json({ deleted: true });
});

app.post("/api/notes", (request, response) => {
  const { userId } = request.body;
  const body = typeof request.body.body === "string"
    ? request.body.body.trim()
    : typeof request.body.text === "string" ? request.body.text.trim() : "";
  if (!isValidUser(userId) || !body || body.length > 200) return response.status(400).json({ error: "A valid account and note text (maximum 200 characters) are required." });
  const id = randomUUID();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000);
  database.prepare("INSERT INTO notes (id, author_id, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, userId, body, createdAt.toISOString(), expiresAt.toISOString());
  emitUserChange([userId, ...connectionsOf(userId)], "notes", { noteId: id });
  response.status(201).json({ note: { id, authorId: userId, authorName: userById.get(userId).name, initials: initials(userById.get(userId).name), connectionStatus: "self", body, text: body, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() } });
});

app.delete("/api/notes/:id", (request, response) => {
  const userId = typeof request.query.userId === "string" ? request.query.userId : "";
  const result = database.prepare("DELETE FROM notes WHERE id = ? AND author_id = ?").run(request.params.id, userId);
  if (!Number(result.changes)) return response.status(404).json({ error: "Note not found for this account." });
  emitUserChange([userId, ...connectionsOf(userId)], "notes", { noteId: request.params.id });
  response.json({ deleted: true });
});

app.post("/api/location-shares", (request, response) => {
  const senderId = request.body.senderId ?? request.body.userId;
  const { recipientId, consent } = request.body;
  const durationMinutes = request.body.durationMinutes ?? request.body.expiresInMinutes ?? 15;
  const coords = request.body.coords && typeof request.body.coords === "object" ? request.body.coords : request.body;
  const latitude = coords.latitude ?? coords.lat;
  const longitude = coords.longitude ?? coords.lng;
  const accuracy = coords.accuracy;
  const hasCoordinates = latitude !== undefined || longitude !== undefined;
  if (!isValidUser(senderId) || !isValidUser(recipientId) || senderId === recipientId || consent !== true) {
    return response.status(400).json({ error: "Valid senderId and recipientId accounts plus explicit consent: true are required." });
  }
  if (!isConnected(senderId, recipientId)) return response.status(403).json({ error: "Live location can only be shared with an accepted connection." });
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 15) {
    return response.status(400).json({ error: "expiresInMinutes must be an integer from 1 to 15." });
  }
  if (hasCoordinates && (
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10000))
  )) return response.status(400).json({ error: "Coordinates must be valid latitude/longitude values and optional accuracy between 0 and 10,000m." });
  const id = randomUUID();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + durationMinutes * 60 * 1000).toISOString();
  database.prepare(`
    INSERT INTO live_location_shares
      (id, sender_id, recipient_id, latitude, longitude, accuracy, created_at, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, senderId, recipientId, hasCoordinates ? latitude : null, hasCoordinates ? longitude : null,
    hasCoordinates ? (accuracy ?? null) : null, createdAt.toISOString(), hasCoordinates ? createdAt.toISOString() : null, expiresAt);
  const previousMessage = database.prepare(`
    SELECT COALESCE(MAX(id), 0) AS id FROM messages
    WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
  `).get(senderId, recipientId, recipientId, senderId).id;
  database.prepare("INSERT OR IGNORE INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)")
    .run(recipientId, senderId, previousMessage, createdAt.toISOString());
  const messageResult = database.prepare(`
    INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json)
    VALUES (?, ?, ?, ?, 'location', ?)
  `).run(senderId, recipientId, "Live location shared", createdAt.toISOString(), JSON.stringify({ shareId: id, expiresAt }));
  const messageId = Number(messageResult.lastInsertRowid);
  database.prepare(`
    INSERT INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at
  `).run(senderId, recipientId, messageId, createdAt.toISOString());
  emitUserChange([senderId, recipientId], "message", { messageId, senderId, recipientId, body: "Live location shared", summary: "📍 Live location", senderName: userById.get(senderId)?.name, kind: "location" });
  pushMessage({ id: messageId, senderId, recipientId, kind: "location", body: "", payload: { shareId: id } });
  emitToChat(recipientId, "location:shared", { id, senderId, expiresAt });
  emitUserChange([senderId, recipientId], "location-share", { shareId: id });
  response.status(201).json({ share: { id, senderId, recipientId, latitude: hasCoordinates ? latitude : null, longitude: hasCoordinates ? longitude : null, accuracy: hasCoordinates ? (accuracy ?? null) : null, createdAt: createdAt.toISOString(), updatedAt: hasCoordinates ? createdAt.toISOString() : null, expiresAt } });
});

function patchLocationShare(request, response) {
  const { userId } = request.body;
  const coords = request.body.coords && typeof request.body.coords === "object" ? request.body.coords : request.body;
  const latitude = coords.latitude ?? coords.lat;
  const longitude = coords.longitude ?? coords.lng;
  const accuracy = coords.accuracy;
  const share = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, expires_at AS expiresAt, revoked_at AS revokedAt
    FROM live_location_shares WHERE id = ?
  `).get(request.params.id);
  if (!isValidUser(userId) || !share || share.senderId !== userId) return response.status(404).json({ error: "Active location share not found for this account." });
  if (share.revokedAt || Date.parse(share.expiresAt) <= Date.now()) {
    database.prepare("UPDATE live_location_shares SET latitude = NULL, longitude = NULL, accuracy = NULL WHERE id = ?").run(share.id);
    return response.status(410).json({ error: "This location share has expired or been revoked." });
  }
  if (!isConnected(share.senderId, share.recipientId)) return response.status(403).json({ error: "The recipient is no longer an accepted connection." });
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 10000))) {
    return response.status(400).json({ error: "Coordinates must be valid latitude/longitude values and optional accuracy between 0 and 10,000m." });
  }
  const updatedAt = new Date().toISOString();
  database.prepare("UPDATE live_location_shares SET latitude = ?, longitude = ?, accuracy = ?, updated_at = ? WHERE id = ?")
    .run(latitude, longitude, accuracy ?? null, updatedAt, share.id);
  const event = { id: share.id, senderId: share.senderId, latitude, longitude, accuracy: accuracy ?? null, updatedAt, expiresAt: share.expiresAt };
  emitToChat(share.recipientId, "location:update", event);
  emitUserChange([share.senderId], "location-share", { shareId: share.id });
  response.json({ share: event });
}

app.patch("/api/location-shares/:id", patchLocationShare);
app.patch("/api/location-shares", (request, response) => {
  if (typeof request.body.shareId !== "string") return response.status(400).json({ error: "shareId is required." });
  request.params.id = request.body.shareId;
  return patchLocationShare(request, response);
});

function revokeLocationShare(request, response) {
  const userId = request.body?.userId ?? request.query.userId;
  const share = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, revoked_at AS revokedAt
    FROM live_location_shares WHERE id = ?
  `).get(request.params.id);
  if (!isValidUser(userId) || !share || ![share.senderId, share.recipientId].includes(userId)) {
    return response.status(404).json({ error: "Location share not found for this account." });
  }
  if (!share.revokedAt) {
    database.prepare(`
      UPDATE live_location_shares SET revoked_at = ?, latitude = NULL, longitude = NULL, accuracy = NULL WHERE id = ?
    `).run(new Date().toISOString(), share.id);
  }
  emitToChat(share.recipientId, "location:revoked", { id: share.id, senderId: share.senderId });
  emitUserChange([share.senderId, share.recipientId], "location-share", { shareId: share.id });
  response.json({ revoked: true, id: share.id });
}

app.delete("/api/location-shares/:id", revokeLocationShare);
app.delete("/api/location-shares", (request, response) => {
  if (typeof request.body.shareId !== "string") return response.status(400).json({ error: "shareId is required." });
  request.params.id = request.body.shareId;
  return revokeLocationShare(request, response);
});

function reminderTime(event) {
  const at = Date.parse(event.startsAt) - event.remindMinutes * 60_000;
  return at > Date.now() ? new Date(at).toISOString() : null;
}

/** One line that says what a message is, for a notification. */
function messageSummary(kind, body, payload) {
  if (kind === "text") return body;
  if (payload.once) return "📷 View once photo";
  if (kind === "media") {
    const files = rowsFor("SELECT original_name AS name, mime_type AS type FROM media_files WHERE id IN (?)", payload.mediaIds ?? []);
    const first = files[0];
    if (!first) return "Sent a file";
    const many = files.length > 1 ? `${files.length} ` : "";
    if (first.name.startsWith("sticker-")) return "Sticker";
    if (first.name.startsWith("videonote-")) return "📹 Video message";
    if (first.type.startsWith("image/")) return `📷 ${many ? `${many}photos` : "Photo"}${body ? ` · ${body}` : ""}`;
    if (first.type.startsWith("video/")) return `🎥 ${many ? `${many}videos` : "Video"}${body ? ` · ${body}` : ""}`;
    if (first.type.startsWith("audio/")) return "🎤 Voice message";
    return `📄 ${first.name}`;
  }
  if (kind === "poll") return `📊 ${payload.question}`;
  if (kind === "event") return `📅 ${payload.title}`;
  if (kind === "location") return payload.shareId ? "📍 Live location" : "📍 Location";
  if (kind === "contact") return `👤 ${payload.contacts?.[0]?.name ?? "Contact"}`;
  return "Shared a post";
}

/** Tells the other side's closed or hidden INChat about a new message. */
function pushMessage({ id, senderId, recipientId, kind, body, payload }) {
  const group = groups.groupOf(recipientId);
  if (group?.kind === "saved") return;
  const sender = userById.get(senderId)?.name ?? "INChat";
  const chatId = group ? recipientId : senderId;
  const sealed = kind === "encrypted" || e2ee.isSealed(senderId, recipientId);
  const title = sealed ? "INChat" : group ? `${sender} · ${userById.get(recipientId)?.name ?? "Group"}` : sender;
  for (const userId of groups.audience(recipientId)) {
    if (userId === senderId || features.isMuted(userId, chatId)) continue;
    const face = group ? "" : account.faceOf(senderId, userId);
    account.notify(userId, "messages", { title, body: sealed ? `New message from ${sender}` : messageSummary(kind, body, payload), tag: `chat-${chatId}`, url: `/?chat=${encodeURIComponent(chatId)}`, chatId, messageId: id, ...(face && { face }), ...(sealed && { sealed, from: sender }) }, { urgent: true });
  }
}

/** A message that has arrived before under the sender's own id for it. */
const sentAlready = (senderId, clientId) => database.prepare("SELECT id, created_at AS createdAt, content_type AS kind, metadata_json AS payloadJson FROM messages WHERE sender_id = ? AND client_id = ?").get(senderId, clientId) ?? null;

/** Keeps a message that was checked and tells everyone in the chat. */
function saveMessage({ senderId, recipientId, kind, body, payload, clientId = null, replyToId }) {
  if (kind !== "encrypted" && e2ee.isSealed(senderId, recipientId)) throw new Error("A plain message cannot go into an encrypted chat.");
  const createdAt = new Date().toISOString();
  const previousMessage = database.prepare(`
    SELECT COALESCE(MAX(id), 0) AS id FROM messages
    WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
  `).get(senderId, recipientId, recipientId, senderId).id;
  database.prepare(`
    INSERT OR IGNORE INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
  `).run(recipientId, senderId, previousMessage, createdAt);
  const result = database.prepare(`
    INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json, client_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(senderId, recipientId, body || "", createdAt, kind, Object.keys(payload).length ? JSON.stringify(payload) : null, clientId);
  const id = Number(result.lastInsertRowid);
  features.setReply(id, replyToId, senderId, recipientId);
  database.prepare(`
    INSERT INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at
  `).run(senderId, recipientId, id, createdAt);
  for (const mediaId of payload.mediaIds ?? []) {
    database.prepare("UPDATE media_files SET recipient_id = ? WHERE id = ? AND owner_id = ?").run(recipientId, mediaId, senderId);
  }
  if (kind === "event" && payload.remindMinutes) account.setReminder(id, senderId, reminderTime(payload));
  emitUserChange([senderId, recipientId], "message", { messageId: id, senderId, senderName: userById.get(senderId)?.name, recipientId, body, summary: kind === "encrypted" ? "" : String(messageSummary(kind, body, payload) ?? "").slice(0, 180), kind, createdAt, clientId });
  pushMessage({ id, senderId, recipientId, kind, body, payload });
  automation.answer(senderId, recipientId);
  return { id, createdAt };
}

app.post("/api/messages", (request, response) => {
  const { senderId, recipientId } = request.body;
  const kind = request.body.kind ?? "text";
  let body = typeof request.body.body === "string" ? request.body.body.trim() : "";
  let payload = request.body.payload && typeof request.body.payload === "object" && !Array.isArray(request.body.payload)
    ? { ...request.body.payload }
    : {};
  if (Array.isArray(request.body.mediaIds)) payload.mediaIds = request.body.mediaIds;
  if (!isValidUser(senderId) || !isValidUser(recipientId) || senderId === recipientId || groups.groupOf(senderId)) {
    return response.status(400).json({ error: "Valid, different senderId and recipientId accounts are required." });
  }
  if (!isConnected(senderId, recipientId)) {
    return response.status(403).json({ error: "Accept this account's connection request before messaging." });
  }
  if (!["text", "media", "contact", "poll", "event", "location", "feed", "encrypted"].includes(kind)) {
    return response.status(400).json({ error: "This kind of message cannot be sent." });
  }
  const clientId = typeof request.body.clientId === "string" && /^[\w-]{8,60}$/.test(request.body.clientId) ? request.body.clientId : null;
  const already = clientId && sentAlready(senderId, clientId);
  if (already) return response.json({ id: already.id, createdAt: already.createdAt, kind: already.kind, payload: messagePayload(already, senderId), repeated: true });
  if (kind === "text" && (!body || body.length > 2000)) return response.status(400).json({ error: "Text messages must contain 1–2,000 characters." });
  if (kind !== "text" && body.length > 2000) return response.status(400).json({ error: "Message text must be at most 2,000 characters." });

  if (kind === "encrypted") {
    // Sealed on the sender's device: the server checks its shape and that the files are the sender's, and learns nothing else.
    const sealed = sealedEvent(payload.sealed);
    const mediaIds = payload.mediaIds ?? [];
    if (!sealed || body) return response.status(400).json({ error: "This message could not be read as an encrypted one." });
    if (!e2ee.wasSealed(senderId, recipientId)) return response.status(409).json({ error: "This chat is not encrypted yet.", code: "not_sealed" });
    if (!Array.isArray(mediaIds) || mediaIds.length > 20 || new Set(mediaIds).size !== mediaIds.length || mediaIds.some((id) => typeof id !== "string" || !database.prepare("SELECT 1 FROM media_files WHERE id = ? AND owner_id = ? AND recipient_id IS NULL").get(id, senderId))) {
      return response.status(404).json({ error: "Every mediaId must be an unshared upload owned by senderId." });
    }
    payload = { sealed, ...(mediaIds.length ? { mediaIds } : {}) };
  } else if (kind === "media") {
    const mediaIds = payload.mediaIds;
    if (!Array.isArray(mediaIds) || mediaIds.length < 1 || mediaIds.length > 10 || mediaIds.some((id) => typeof id !== "string")) {
      return response.status(400).json({ error: "Media messages require 1–10 uploaded mediaIds." });
    }
    const files = mediaIds.map((id) => database.prepare("SELECT id FROM media_files WHERE id = ? AND owner_id = ? AND recipient_id IS NULL").get(id, senderId));
    if (files.some((file) => !file)) return response.status(404).json({ error: "Every mediaId must be an unshared upload owned by senderId." });
    // A voice message can carry the words written down while it was recorded.
    const viewOnce = payload.once === true;
    if (viewOnce && (mediaIds.length !== 1 || groups.groupOf(recipientId)?.kind === "saved" || !database.prepare("SELECT 1 FROM media_files WHERE id = ? AND mime_type IN ('image/jpeg', 'image/png', 'image/webp')").get(mediaIds[0]))) {
      return response.status(400).json({ error: "Only a photo can be sent to view once, one at a time." });
    }
    const transcript = typeof payload.transcript === "string" ? payload.transcript.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 4000) : "";
    payload = { mediaIds: [...new Set(mediaIds)], ...(transcript ? { transcript } : {}) };
    if (payload.mediaIds.length !== mediaIds.length) return response.status(400).json({ error: "Duplicate mediaIds are not allowed." });
    if (viewOnce) {
      // The words under it are part of what is seen once, so they do not stand in the chat.
      payload = { mediaIds: payload.mediaIds, once: true, ...(body ? { caption: body } : {}) };
      body = "";
      once.mark(mediaIds[0]);
    }
  } else if (kind === "feed") {
    const postId = typeof payload.postId === "string" ? payload.postId : "";
    if (!canSeePost(postId, senderId)) {
      return response.status(404).json({ error: "The post or reel you are sharing is no longer available." });
    }
    payload = { postId };
  } else if (kind === "contact") {
    const ids = [...new Set(Array.isArray(payload.contactIds) ? payload.contactIds : [payload.contactId])];
    const allowed = ids.length >= 1 && ids.length <= 10 && ids.every((id) => isValidUser(id) && !groups.groupOf(id) && (id === senderId || isConnected(senderId, id)));
    if (!allowed) return response.status(403).json({ error: "Share up to 10 of your own contacts." });
    payload = { contacts: ids.map((id) => ({ id, name: userById.get(id).name })) };
  } else if (kind === "poll") {
    const question = typeof payload.question === "string" ? payload.question.trim() : body;
    const options = payload.options;
    if (!question || question.length > 300 || !Array.isArray(options) || options.length < 2 || options.length > 8 ||
      options.some((option) => typeof option !== "string" || !option.trim() || option.trim().length > 100)) {
      return response.status(400).json({ error: "A poll needs a question and 2 to 8 answers." });
    }
    payload = { question, options: options.map((option) => option.trim()), ...(payload.multiple === true ? { multiple: true } : {}) };
    payload.optionIds = options.map((_option, index) => String(index));
  } else if (kind === "event") {
    const title = typeof payload.title === "string" ? payload.title.trim() : body;
    const startsAt = typeof payload.startsAt === "string" && Number.isFinite(Date.parse(payload.startsAt)) ? new Date(payload.startsAt).toISOString() : "";
    const place = typeof payload.place === "string" ? payload.place.trim() : typeof payload.location === "string" ? payload.location.trim() : "";
    const description = typeof payload.description === "string" ? payload.description.trim() : "";
    if (!title || title.length > 200 || !startsAt || place.length > 200 || description.length > 1000) {
      return response.status(400).json({ error: "An event needs a name and a start time." });
    }
    const ends = typeof payload.endsAt === "string" ? Date.parse(payload.endsAt) : NaN;
    if (ends <= Date.parse(startsAt)) return response.status(400).json({ error: "The event must end after it starts.", field: "endsAt" });
    const coverId = typeof payload.coverMediaId === "string" ? payload.coverMediaId : "";
    if (coverId && !database.prepare("SELECT 1 FROM media_files WHERE id = ? AND owner_id = ? AND recipient_id IS NULL AND mime_type LIKE 'image/%'").get(coverId, senderId)) {
      return response.status(404).json({ error: "Choose the cover picture again." });
    }
    payload = {
      title, startsAt, place, description,
      ...(ends > Date.parse(startsAt) ? { endsAt: new Date(ends).toISOString() } : {}),
      ...(typeof payload.cover === "string" && /^[a-z]{3,12}$/.test(payload.cover) ? { cover: payload.cover } : {}),
      ...(["voice", "video"].includes(payload.call) ? { call: payload.call } : {}),
      ...([15, 30, 60, 1440].includes(payload.remindMinutes) ? { remindMinutes: payload.remindMinutes } : {}),
      ...(payload.guests === true ? { guests: true } : {}),
      ...(coverId ? { mediaIds: [coverId] } : {}),
    };
  } else if (kind === "location") {
    if (payload.shareId !== undefined || payload.liveShareId !== undefined) {
      return response.status(400).json({ error: "Share a live location from the location screen." });
    }
    if (!Number.isFinite(payload.latitude) || payload.latitude < -90 || payload.latitude > 90 ||
      !Number.isFinite(payload.longitude) || payload.longitude < -180 || payload.longitude > 180 ||
      (payload.accuracy !== undefined && (!Number.isFinite(payload.accuracy) || payload.accuracy < 0 || payload.accuracy > 10000))) {
      return response.status(400).json({ error: "This location could not be sent." });
    }
    const label = typeof payload.label === "string" ? payload.label.trim().slice(0, 120) : "";
    payload = {
      latitude: payload.latitude,
      longitude: payload.longitude,
      ...(payload.accuracy === undefined ? {} : { accuracy: payload.accuracy }),
      ...(label ? { label } : {}),
    };
  }

  const { id, createdAt } = saveMessage({ senderId, recipientId, kind, body, payload, clientId, replyToId: kind === "encrypted" ? undefined : request.body.replyToId });
  response.status(201).json({ id, createdAt, kind, payload: messagePayload({ id, kind, payloadJson: JSON.stringify(payload) }, senderId) });
});

const actorOf = (request) => { const userId = request.authenticatedLocalUserId ?? request.body?.userId ?? request.query.userId; return isValidUser(userId) ? userId : ""; };
deleting.register({ app, actor: actorOf });
stickers.register({ app, actor: actorOf });

app.post("/api/polls/:id/votes", (request, response) => {
  const { userId } = request.body;
  let optionIndex = request.body.optionIndex;
  if (optionIndex === undefined && request.body.optionId !== undefined) {
    const optionId = String(request.body.optionId);
    const pollPayload = database.prepare("SELECT metadata_json AS payloadJson FROM messages WHERE id = ? AND content_type = 'poll'")
      .get(Number(request.params.id));
    const optionIds = parseJson(pollPayload?.payloadJson, {}).optionIds;
    optionIndex = Array.isArray(optionIds) ? optionIds.indexOf(optionId) : Number(optionId);
  }
  const message = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, metadata_json AS payloadJson
    FROM messages WHERE id = ? AND content_type = 'poll'
  `).get(Number(request.params.id));
  if (!isValidUser(userId) || !Number.isSafeInteger(optionIndex)) return response.status(400).json({ error: "A valid userId and integer optionIndex are required." });
  if (!message || !([message.senderId, message.recipientId].includes(userId) || groups.isMember(message.recipientId, userId))) return response.status(404).json({ error: "Poll not found in this account's chats." });
  const poll = parseJson(message.payloadJson, {});
  if (optionIndex < 0 || optionIndex >= poll.options.length) return response.status(400).json({ error: "optionIndex is outside the poll options." });
  const chosen = request.body.selected !== false;
  // Kept from before several answers were possible. Once someone votes again it must not be copied back at the next start.
  database.prepare("DELETE FROM poll_votes WHERE message_id = ? AND user_id = ?").run(message.id, userId);
  if (!poll.multiple || !chosen) {
    database.prepare(`DELETE FROM poll_choices WHERE message_id = ? AND user_id = ?${chosen ? "" : " AND option_index = ?"}`).run(message.id, userId, ...(chosen ? [] : [optionIndex]));
  }
  if (chosen) database.prepare("INSERT OR IGNORE INTO poll_choices (message_id, user_id, option_index) VALUES (?, ?, ?)").run(message.id, userId, optionIndex);
  emitUserChange([message.senderId, message.recipientId], "poll", { messageId: message.id });
  response.json({ messageId: message.id, optionIndex, optionId: String(optionIndex) });
});

app.post("/api/events/:id/rsvp", (request, response) => {
  const userId = request.body.userId;
  const responseChoice = request.body.response ?? request.body.status;
  const status = ({
    yes: "going",
    going: "going",
    interested: "maybe",
    maybe: "maybe",
    no: "declined",
    not_going: "declined",
    declined: "declined",
  })[responseChoice];
  const message = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId, metadata_json AS payloadJson
    FROM messages WHERE id = ? AND content_type = 'event'
  `).get(Number(request.params.id));
  if (!isValidUser(userId) || !["going", "maybe", "declined"].includes(status)) return response.status(400).json({ error: "A valid userId and status (going, maybe, declined) are required." });
  if (!message || !([message.senderId, message.recipientId].includes(userId) || groups.isMember(message.recipientId, userId))) return response.status(404).json({ error: "Event not found in this account's chats." });
  database.prepare(`
    INSERT INTO event_rsvps (message_id, user_id, status, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(message_id, user_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
  `).run(message.id, userId, status, new Date().toISOString());
  const details = parseJson(message.payloadJson, {});
  account.setReminder(message.id, userId, status !== "declined" && details.remindMinutes ? reminderTime(details) : null);
  emitUserChange([message.senderId, message.recipientId], "event", { messageId: message.id });
  const normalizedResponse = status === "going" ? "going" : status === "maybe" ? "interested" : "not_going";
  response.json({ messageId: message.id, status, response: normalizedResponse });
});

/** Marks a chat read up to a message, or up to its last one. */
function markRead(userId, peerId, limit = Number.MAX_SAFE_INTEGER) {
  const lastMessageId = groups.groupOf(peerId)
    ? database.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages WHERE recipient_id = ? AND id <= ?").get(peerId, limit).id
    : database.prepare(`
      SELECT COALESCE(MAX(id), 0) AS id FROM messages
      WHERE id <= ? AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
    `).get(limit, userId, peerId, peerId, userId).id;
  const updatedAt = new Date().toISOString();
  // The marker never moves back: another device of this person may have read further.
  database.prepare(`
    INSERT INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, peer_id) DO UPDATE SET updated_at = excluded.updated_at,
      last_read_message_id = CASE WHEN chat_reads.last_read_message_id > excluded.last_read_message_id THEN chat_reads.last_read_message_id ELSE excluded.last_read_message_id END
  `).run(userId, peerId, lastMessageId, updatedAt);
  emitUserChange([userId, peerId], "read", { contactId: peerId });
  return { contactId: peerId, lastReadMessageId: lastMessageId, updatedAt };
}
app.post("/api/chats/:contactId/read", (request, response) => {
  const { userId, upTo } = request.body;
  const peerId = request.params.contactId;
  if (!isValidUser(userId) || !isValidUser(peerId) || userId === peerId) return response.status(400).json({ error: "A valid account and contactId are required." });
  if (!groups.isLinked(userId, peerId)) return response.status(403).json({ error: "Chat markers require an accepted connection." });
  // The newest message the client has shown, so one that arrived meanwhile stays unread. Older clients send none.
  if (upTo !== undefined && !(Number.isSafeInteger(upTo) && upTo >= 0)) return response.status(400).json({ error: "upTo must be a message id." });
  response.json(markRead(userId, peerId, upTo));
});

// The buttons of a message's notification (public/service-worker.js). They work for a day; after that a tap opens INChat.
const answersFor = 86_400_000;
function answering(request, response) {
  const who = account.whoAnswers(request.body);
  const message = who && database.prepare("SELECT created_at AS createdAt FROM messages WHERE id = ?").get(who.messageId);
  if (who && message && !admin.isStopped(who.userId) && Date.now() - Date.parse(message.createdAt) < answersFor && groups.canTalk(who.userId, who.chatId)) return who;
  response.status(403).json({ error: "This can only be answered in INChat." });
  return null;
}
app.post("/api/push/read", (request, response) => {
  const who = answering(request, response);
  if (who) response.json(markRead(who.userId, who.chatId, who.messageId));
});
app.post("/api/push/reply", (request, response) => {
  const who = answering(request, response);
  if (!who) return;
  const { id } = request.body;
  const body = typeof request.body.text === "string" ? request.body.text.trim() : "";
  if (!body || body.length > 2000 || typeof id !== "string" || !/^[\w-]{8,60}$/.test(id)) return response.status(400).json({ error: "Text messages must contain 1–2,000 characters." });
  // Only a device of the person can seal it.
  if (e2ee.isSealed(who.userId, who.chatId)) return response.status(409).json({ error: "This chat is encrypted. Answer it in INChat.", code: "sealed" });
  const refused = groups.refusal(who.userId, who.chatId);
  if (refused) return response.status(403).json(refused);
  if (!sentAlready(who.userId, id)) saveMessage({ senderId: who.userId, recipientId: who.chatId, kind: "text", body, payload: {}, clientId: id });
  response.status(201).json({ sent: true });
});

app.post("/api/messages/read-all", (request, response) => {
  const { userId } = request.body;
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  const incoming = database.prepare(`
    SELECT sender_id AS peerId, MAX(id) AS lastReadMessageId
    FROM messages WHERE recipient_id = ? GROUP BY sender_id
  `).all(userId);
  for (const row of database.prepare(`
    SELECT recipient_id AS peerId, MAX(id) AS lastReadMessageId FROM messages
    WHERE recipient_id IN (${groups.mineSql}) GROUP BY recipient_id
  `).all(userId)) incoming.push({ ...row, isGroup: true });
  const updatedAt = new Date().toISOString();
  for (const row of incoming) {
    database.prepare(`
      INSERT INTO chat_reads (user_id, peer_id, last_read_message_id, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, updated_at = excluded.updated_at
    `).run(userId, row.peerId, row.lastReadMessageId, updatedAt);
    // Nobody in a group is shown who has read what.
    emitUserChange(row.isGroup ? [userId] : [userId, row.peerId], "read", { contactId: row.peerId, lastReadMessageId: row.lastReadMessageId });
  }
  response.json({ markedRead: incoming.length, updatedAt });
});

app.put("/api/chats/:contactId/preferences", (request, response) => {
  const { userId, theme } = request.body;
  const peerId = request.params.contactId;
  if (!isValidUser(userId) || !isValidUser(peerId) || userId === peerId || !isConnected(userId, peerId)) {
    return response.status(403).json({ error: "Chat preferences require a valid accepted connection." });
  }
  const normalizedTheme = normalizeChatTheme(theme);
  if (!normalizedTheme) return response.status(400).json({ error: "Choose one of the chat themes." });
  // A photo must be one's own, or the one this chat already wears.
  if (normalizedTheme.wallpaper.startsWith("photo-") && !wearsPhoto(normalizedTheme.wallpaper, userId)
    && !database.prepare("SELECT 1 FROM media_files WHERE id = ? AND owner_id = ? AND mime_type LIKE 'image/%'").get(normalizedTheme.wallpaper.slice(6), userId)) {
    return response.status(403).json({ error: "Choose one of your own photos." });
  }
  const updatedAt = new Date().toISOString();
  const save = (owner, peer) => database.prepare(`
    INSERT INTO chat_preferences (user_id, peer_id, theme_json, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, peer_id) DO UPDATE SET theme_json = excluded.theme_json, updated_at = excluded.updated_at
  `).run(owner, peer, JSON.stringify(normalizedTheme), updatedAt);
  save(userId, peerId);
  if (request.body.scope === "everyone") {
    const group = groups.groupOf(peerId);
    if (group) groups.audience(peerId).filter((id) => id !== userId).forEach((id) => save(id, peerId));
    else save(peerId, userId);
    if (group?.kind !== "saved") {
      const id = Number(database.prepare("INSERT INTO messages (sender_id, recipient_id, body, created_at, content_type, metadata_json) VALUES (?, ?, ?, ?, 'notice', ?)")
        .run(userId, peerId, "changed the chat theme", updatedAt, JSON.stringify({ notice: "theme" })).lastInsertRowid);
      emitUserChange([userId, peerId], "message", { messageId: id, senderId: userId, recipientId: peerId, kind: "notice" });
    }
    emitUserChange([userId, peerId], "chat-preferences", { contactId: peerId });
  } else emitUserChange([userId], "chat-preferences", { contactId: peerId });
  response.json({ contactId: peerId, theme: normalizedTheme, updatedAt });
});

app.delete("/api/chats/:contactId", (request, response) => {
  const userId = request.body?.userId ?? request.query.userId;
  const peerId = request.params.contactId;
  if (!isValidUser(userId) || !isValidUser(peerId) || userId === peerId) {
    return response.status(400).json({ error: "A valid userId and different contactId are required." });
  }
  if (!groups.isLinked(userId, peerId)) return response.status(403).json({ error: "Chat deletion requires an accepted connection." });
  if (groups.groupOf(peerId)) {
    const members = groups.audience(peerId);
    hideConversation(userId, peerId);
    groups.leave(peerId, userId);
    emitConnectionChanged(members);
    return response.json({ deleted: true, deletedMessages: 0, deletedCalls: 0, contactId: peerId });
  }
  const persistedActiveCall = database.prepare(`
    SELECT 1 FROM calls
    WHERE ((caller_id = ? AND recipient_id = ?) OR (caller_id = ? AND recipient_id = ?))
      AND status IN ('ringing', 'active')
  `).get(userId, peerId, peerId, userId);
  if (persistedActiveCall || [...activeCalls.values()].some((call) => [call.callerId, call.recipientId].includes(userId)
    && [call.callerId, call.recipientId].includes(peerId))) {
    return response.status(409).json({ error: "End the active call before deleting this conversation." });
  }
  const messages = database.prepare(`
    SELECT content_type AS kind, metadata_json AS payloadJson FROM messages
    WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
  `).all(userId, peerId, peerId, userId);
  const mediaIds = [...new Set(messages.flatMap((message) => parseJson(message.payloadJson, {}).mediaIds ?? []))];
  const shareRows = database.prepare(`
    SELECT id, sender_id AS senderId, recipient_id AS recipientId FROM live_location_shares
    WHERE ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
      AND revoked_at IS NULL
  `).all(userId, peerId, peerId, userId);
  const [userAId, userBId] = [userId, peerId].sort();
  let deletedMessages = 0;
  let deletedCalls = 0;
  const revokedAt = new Date().toISOString();
  database.exec("BEGIN IMMEDIATE");
  try {
    deletedMessages = Number(database.prepare(`
      DELETE FROM messages
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
    `).run(userId, peerId, peerId, userId).changes);
    deletedCalls = Number(database.prepare(`
      DELETE FROM calls
      WHERE (caller_id = ? AND recipient_id = ?) OR (caller_id = ? AND recipient_id = ?)
    `).run(userId, peerId, peerId, userId).changes);
    database.prepare("DELETE FROM chat_reads WHERE (user_id = ? AND peer_id = ?) OR (user_id = ? AND peer_id = ?)")
      .run(userId, peerId, peerId, userId);
    database.prepare("DELETE FROM chat_preferences WHERE (user_id = ? AND peer_id = ?) OR (user_id = ? AND peer_id = ?)")
      .run(userId, peerId, peerId, userId);
    database.prepare("DELETE FROM connection_requests WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)")
      .run(userId, peerId, peerId, userId);
    database.prepare("DELETE FROM connections WHERE user_a_id = ? AND user_b_id = ?").run(userAId, userBId);
    database.prepare("DELETE FROM admin_chats WHERE user_a_id = ? AND user_b_id = ?").run(userAId, userBId);
    database.prepare(`
      UPDATE live_location_shares SET revoked_at = ?, latitude = NULL, longitude = NULL, accuracy = NULL
      WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
    `).run(revokedAt, userId, peerId, peerId, userId);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }

  for (const share of shareRows) emitToChat(share.recipientId, "location:revoked", { id: share.id, senderId: share.senderId });
  for (const mediaId of mediaIds) {
    const owner = database.prepare("SELECT owner_id AS ownerId FROM media_files WHERE id = ?").get(mediaId);
    if (owner) cleanupMediaIfUnreferenced(mediaId, owner.ownerId);
  }
  emitConnectionChanged([userId, peerId]);
  response.json({ deleted: true, deletedMessages, deletedCalls, contactId: peerId });
});

app.delete("/api/calls", (request, response) => {
  const userId = request.body?.userId ?? request.query.userId;
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  const removed = database.prepare(`
    INSERT OR IGNORE INTO hidden_calls (user_id, call_id, hidden_at)
    SELECT ?, id, ? FROM calls WHERE (caller_id = ? OR recipient_id = ?) AND status NOT IN ('ringing', 'active')
  `).run(userId, new Date().toISOString(), userId, userId);
  dropHiddenCalls(userId);
  if (removed.changes > 0) emitUserChange([userId], "call-deleted");
  response.json({ deletedCalls: Number(removed.changes) });
});

app.delete("/api/calls/:callId", (request, response) => {
  const userId = request.body?.userId ?? request.query.userId;
  const callId = Number(request.params.callId);
  if (!Number.isSafeInteger(callId) || callId < 1 || !isValidUser(userId)) {
    return response.status(400).json({ error: "A valid callId and userId are required." });
  }
  const call = database.prepare(`
    SELECT caller_id AS callerId, recipient_id AS recipientId, status
    FROM calls WHERE id = ?
  `).get(callId);
  if (!call || ![call.callerId, call.recipientId].includes(userId)) {
    return response.status(404).json({ error: "Call history entry not found for this account." });
  }
  if (call.status === "ringing" || call.status === "active") {
    return response.status(409).json({ error: "An active call cannot be deleted from call history." });
  }
  const hide = database.prepare("INSERT OR IGNORE INTO hidden_calls (user_id, call_id, hidden_at) VALUES (?, ?, ?)");
  const hiddenAt = new Date().toISOString();
  const cleared = (request.query.everyone === "1" ? [call.callerId, call.recipientId] : [userId]).filter((id) => hide.run(id, callId, hiddenAt).changes > 0);
  dropHiddenCalls(userId);
  if (cleared.length) emitUserChange(cleared, "call-deleted", { callId, ...deleting.effectOf(request.query.effect) });
  response.json({ deleted: cleared.length > 0 });
});

app.get("/api/storage", (request, response) => {
  const userId = request.authenticatedLocalUserId ?? request.query.userId;
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required." });
  response.json(getStorageInfo(userId));
});

app.delete("/api/storage", (request, response) => {
  const userId = typeof request.body?.userId === "string" ? request.body.userId : "";
  if (!isValidUser(userId)) return response.status(400).json({ error: "A valid userId is required to clear this account's history." });

  const clearedAt = new Date().toISOString();
  const hiddenMessages = deleting.hideAll(userId);
  const hiddenCalls = database.prepare(`
    INSERT OR IGNORE INTO hidden_calls (user_id, call_id, hidden_at)
    SELECT ?, id, ? FROM calls WHERE caller_id = ? OR recipient_id = ?
  `).run(userId, clearedAt, userId, userId).changes;
  dropHiddenCalls(userId);
  database.prepare("DELETE FROM chat_reads WHERE user_id = ?").run(userId);

  for (const call of [...activeCalls.values()]) {
    if (call.callerId === userId || call.recipientId === userId) finishCall(call.id, "failed");
  }
  const activeShares = database.prepare(`
    SELECT id, recipient_id AS recipientId FROM live_location_shares
    WHERE sender_id = ? AND revoked_at IS NULL
  `).all(userId);
  database.prepare(`
    UPDATE live_location_shares SET revoked_at = ?, latitude = NULL, longitude = NULL, accuracy = NULL
    WHERE sender_id = ? AND revoked_at IS NULL
  `).run(clearedAt, userId);
  for (const share of activeShares) {
    emitToChat(share.recipientId, "location:revoked", { id: share.id, senderId: userId });
  }

  emitUserChange([userId], "storage");
  response.json({ cleared: true, hiddenMessages, hiddenCalls, storage: getStorageInfo(userId) });
});

io.use(async (socket, next) => {
  if (!supabaseAuth) return next();

  const token = typeof socket.handshake.auth?.accessToken === "string" ? socket.handshake.auth.accessToken : "";
  if (!token) return next(new Error("Authentication required."));

  try {
    const authUser = await supabaseUser(token);
    if (!authUser) return next(new Error("Your session is invalid or your email is not verified."));
    const localUser = accountByEmail.get(authUser.email);
    if (!account.assured({ userId: localUser?.id, authUser, claims: tokenClaims(token), token, cookieHeader: socket.handshake.headers.cookie })) {
      return next(new Error("Enter your two-factor code to continue."));
    }
    if (!localUser || socket.handshake.query.userId !== localUser.id) {
      return next(new Error("This connection does not match the signed-in account."));
    }
    if (admin.isStopped(localUser.id)) return next(new Error(stoppedAnswer.error));
    const headers = { get: (name) => socket.handshake.headers[name.toLowerCase()] };
    const device = devices.use(localUser.id, account.sessionKey(tokenClaims(token), token), headers, signedInAt(tokenClaims(token)));
    if (!device) return next(new Error("You were signed out on this device."));
    socket.data.deviceId = device.id;
    socket.data.userId = localUser.id;
    next();
  } catch (error) {
    console.error("Supabase socket-token verification failed.", error);
    next(new Error("Authentication is temporarily unavailable."));
  }
});

io.on("connection", (socket) => {
  const userId = socket.data.userId
    ?? (typeof socket.handshake.query.userId === "string" ? socket.handshake.query.userId : "");
  if (!userById.get(userId)) {
    socket.disconnect(true);
    return;
  }

  const sockets = activeSockets.get(userId) ?? new Set();
  sockets.add(socket.id);
  activeSockets.set(userId, sockets);
  socket.data.userId = userId;
  socket.join(`user:${userId}`);
  announcePresence(userId);
  deliverCallsTo(userId, true);
  registerSocketHandlers(socket, userId);

  socket.on("disconnect", () => {
    const userSockets = activeSockets.get(userId);
    userSockets?.delete(socket.id);
    if (userSockets?.size === 0) {
      activeSockets.delete(userId);
      leaveCalls(userId);
    }
    announcePresence(userId);
  });
});

// A page that comes online is told about calls ringing for it; an account that stays away ends its calls (server/calls.mjs).
function deliverCallsTo(userId, resend = false) {
  for (const call of activeCalls.values()) {
    if (call.recipientId !== userId) continue;
    if (resend && call.status === "ringing") call.incomingNotified = false;
    deliverIncomingCall(call);
  }
}
function checkAway(call, isOnline) {
  const { away, same, over } = lookAtCall(call, isOnline, Date.now());
  if (over) finishCall(call.id, call.status === "ringing" ? "missed" : "completed");
  else if (!same) call.away = away;
}
function leaveCalls(userId) {
  database.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(new Date().toISOString(), userId);
  for (const call of [...activeCalls.values()]) {
    if (call.callerId !== userId && call.recipientId !== userId) continue;
    if (call.recipientId === userId && call.status === "ringing") {
      call.incomingNotified = false;
      continue;
    }
    // Not at once: the call may go on in another tab, or this phone may be back in a moment. A page that is really closed says so (call:end).
    if (call.status !== "ringing" || call.callerId === userId) checkAway(call, onlineChecker());
    if (!realtime) setTimeout(() => { const later = activeCalls.get(call.id); if (later) checkAway(later, onlineChecker()); }, (call.status === "ringing" ? ringingGraceMs : awayGraceMs) + 500).unref();
  }
}

// The live events a signed-in page sends: over Socket.IO locally, and as POST /api/realtime/events when hosted.
function registerSocketHandlers(socket, userId) {
  socket.on("chat:typing", (payload) => {
    const recipientId = typeof payload?.recipientId === "string" ? payload.recipientId : "";
    if (typeof payload?.typing !== "boolean" || !recipientId || recipientId === userId
      || !userById.get(recipientId) || !isConnected(userId, recipientId) || !features.privacyOf(userId).typing) return;
    socket.to(`user:${recipientId}`).emit("chat:typing", {
      senderId: userId,
      recipientId,
      typing: payload.typing,
    });
  });

  socket.on("call:start", (payload, acknowledge) => {
    const recipientId = typeof payload?.recipientId === "string" ? payload.recipientId : "";
    const kind = payload?.kind;
    if (!["voice", "video"].includes(kind) || !recipientId || recipientId === userId || !userById.get(recipientId) || groups.groupOf(recipientId)) {
      acknowledge?.({ error: "Choose a valid connected account and call type." });
      return;
    }
    // In a chat the admin opened, calls go both ways. The rule of the one who is called holds there too: "Nobody" means nobody.
    const withAdmin = isConnected(userId, recipientId) && (admin.isAdmin(userId) || admin.isAdmin(recipientId));
    if (!withAdmin && !groups.areFriends(userId, recipientId)) {
      acknowledge?.({ error: "Accept this account's connection request before calling." });
      return;
    }
    if (withAdmin && admin.isStopped(recipientId)) {
      acknowledge?.({ error: "This account is stopped. Let it in again first." });
      return;
    }
    if (!features.allows(recipientId, userId, "calls", withAdmin)) {
      acknowledge?.({ error: "This person does not take calls from you. Send a message instead." });
      return;
    }
    const busy = [...activeCalls.values()].some((call) =>
      [call.callerId, call.recipientId].includes(userId) || [call.callerId, call.recipientId].includes(recipientId));
    if (busy) {
      acknowledge?.({ error: "One of these accounts is already on a call." });
      return;
    }

    const createdAt = new Date().toISOString();
    const insert = database.prepare(`
      INSERT INTO calls (caller_id, recipient_id, kind, created_at, status)
      VALUES (?, ?, ?, ?, 'ringing')
    `).run(userId, recipientId, kind, createdAt);
    const call = {
      id: String(insert.lastInsertRowid),
      databaseId: Number(insert.lastInsertRowid),
      callerId: userId,
      recipientId,
      kind,
      status: "ringing",
      acceptedAt: null,
      callerReady: false,
      incomingNotified: false,
      deadlineAt: Date.now() + ringTimeoutMs,
      timeout: null,
    };
    // Hosted servers keep no timers; unanswered calls are closed when pages check in (hostedHousekeeping).
    if (!realtime) call.timeout = setTimeout(() => finishCall(call.id, "missed"), ringTimeoutMs);
    activeCalls.set(call.id, call);
    acknowledge?.({ callId: call.id, createdAt, kind, status: "ringing" });
    emitCallDataChanged(call);
  });

  socket.on("call:ready", (payload, acknowledge) => {
    const call = activeCalls.get(String(payload?.callId ?? ""));
    if (!call || call.callerId !== userId || call.status !== "ringing") {
      acknowledge?.({ error: "This call is no longer available." });
      return;
    }
    call.callerReady = true;
    deliverIncomingCall(call);
    acknowledge?.({ ready: true });
  });

  socket.on("call:accept", (payload, acknowledge) => {
    const call = activeCalls.get(String(payload?.callId ?? ""));
    if (!call || call.recipientId !== userId || call.status !== "ringing") {
      acknowledge?.({ error: "This call is no longer available." });
      return;
    }
    call.status = "active";
    call.acceptedAt = Date.now();
    clearTimeout(call.timeout);
    database.prepare("UPDATE calls SET status = 'active', accepted_at = ? WHERE id = ?").run(
      new Date(call.acceptedAt).toISOString(),
      call.databaseId,
    );
    io.to(`user:${call.callerId}`).emit("call:accepted", { callId: call.id });
    // This account's other devices stop ringing.
    io.to(`user:${userId}`).emit("call:answered", { callId: call.id, device: String(payload?.device ?? "") });
    acknowledge?.({ accepted: true });
    emitCallDataChanged(call);
  });

  socket.on("call:decline", (payload) => {
    const call = activeCalls.get(String(payload?.callId ?? ""));
    // `missed`: the phone turned it away by itself (on another call, or no microphone), so nobody said no.
    if (call?.recipientId === userId && call.status === "ringing") finishCall(call.id, payload?.missed ? "missed" : "declined");
  });

  socket.on("call:end", (payload) => {
    const call = activeCalls.get(String(payload?.callId ?? ""));
    if (!call || ![call.callerId, call.recipientId].includes(userId)) return;
    const requestedStatus = payload?.status;
    const status = requestedStatus === "failed" ? "failed" : call.status === "ringing" ? "missed" : "completed";
    finishCall(call.id, status);
  });

  socket.on("call:signal", (payload, acknowledge) => {
    const call = activeCalls.get(String(payload?.callId ?? ""));
    const toUserId = typeof payload?.toUserId === "string" ? payload.toUserId : "";
    if (!call || call.status !== "active" || ![call.callerId, call.recipientId].includes(userId)) {
      acknowledge?.({ error: "This call is no longer active." });
      return;
    }
    const expectedRecipient = userId === call.callerId ? call.recipientId : call.callerId;
    // The setup of a call holds the keys of its sound and picture. In an encrypted chat it passes here sealed, or not at all.
    const sealed = payload?.sealed === undefined ? null : sealedEvent(payload.sealed);
    if (e2ee.isSealed(userId, toUserId) && !sealed) {
      acknowledge?.({ error: "Update INChat to call here.", code: "update_app" });
      return;
    }
    // "again": the other phone is asked to look for a new way. "turn": which offer an answer belongs to.
    const again = payload?.again === true || undefined;
    const turn = Number.isSafeInteger(payload?.turn) ? payload.turn : undefined;
    if (toUserId !== expectedRecipient || (!sealed && !payload?.description && !payload?.candidate && !again)) {
      acknowledge?.({ error: "Invalid call signal." });
      return;
    }
    io.to(`user:${toUserId}`).emit("call:signal", {
      callId: call.id,
      fromUserId: userId,
      ...(sealed ? { sealed } : { description: payload.description, candidate: payload.candidate, again, turn }),
    });
    acknowledge?.({ delivered: true });
  });
}

// Hosted servers keep no timers, so expired items and unanswered or abandoned calls are tidied up
// whenever a page checks in (every 20 seconds per open page).
let lastEphemeralCleanup = 0;
let lastScheduledLook = 0;
function hostedHousekeeping() {
  if (Date.now() - lastScheduledLook >= 15_000) {
    lastScheduledLook = Date.now();
    sendScheduled();
  }
  if (Date.now() - lastEphemeralCleanup >= 60_000) {
    lastEphemeralCleanup = Date.now();
    expireEphemeral();
  }
  const calls = [...activeCalls.values()];
  if (!calls.length) return;
  const isOnline = onlineChecker();
  for (const call of calls) {
    if (call.status === "ringing" && Date.now() >= call.deadlineAt) finishCall(call.id, "missed");
    else checkAway(call, isOnline);
  }
}
realtime?.register({ app, registerSocketHandlers, onArrive: deliverCallsTo, onLeave: leaveCalls, onPresence: announcePresence, onHeartbeat: hostedHousekeeping });

// On Vercel the built page is served by Vercel itself; this server only answers /api.
if (!process.env.VERCEL) {
  const distDirectory = resolve("dist");
  app.use((_request, response, next) => {
    response.setHeader("Content-Security-Policy", contentSecurityPolicy);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  // The files under app/ are named after their content, so what a name holds never changes: kept for a year. The page and
  // its service worker are asked about each time, so that a new version is seen at once.
  app.use(express.static(distDirectory, {
    setHeaders: (response, file) => {
      const name = relative(distDirectory, file).replaceAll("\\", "/");
      if (/^(app|assets)\//.test(name)) response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      else if (name === "index.html" || name === "service-worker.js") response.setHeader("Cache-Control", "no-cache");
    },
  }));
  app.use((request, response, next) => {
    // A file of an earlier version is gone: saying so is right, the page in its place would be kept as that file.
    if (request.method === "GET" && /^\/(app|assets|fonts|brand)\//.test(request.path)) return response.status(404).type("text").send("Not found");
    if (request.method === "GET" && !request.path.startsWith("/api/") && !request.path.startsWith("/socket.io")) {
      response.setHeader("Cache-Control", "no-cache");
      return response.sendFile(resolve(distDirectory, "index.html"), (error) => {
        if (error) next(error);
      });
    }
    return next();
  });
}

app.use((error, request, response, _next) => {
  console.error("Request failed:", error);
  if (!response.headersSent && error instanceof AuthUnavailable) {
    response.setHeader("Retry-After", "2");
    return response.status(503).json({ error: "Authentication is temporarily unavailable. Try again shortly." });
  }
  if (!response.headersSent) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    const message = status === 413
      ? request.path === "/api/media" ? "Files can be up to 25 MB here." : "That is too big to send."
      : status === 400
        ? "INChat could not read that request."
        : "INChat could not do that right now. Try again.";
    response.status(status).json({ error: message });
  }
});

if (!process.env.VERCEL) {
  const listenHost = process.env.HOST ?? (process.env.NODE_ENV === "production" ? "0.0.0.0" : lanHost || "127.0.0.1");
  // Caddy keeps a connection to this server for up to two minutes and reuses it. Node closes an idle connection after
  // 5 seconds, and a database wait can hold this thread for longer than that, so a POST that arrived on such a
  // connection was dropped and Caddy answered 502 ("connection reset by peer"): photos, reels and read marks failed.
  // Staying open longer than Caddy does means Caddy is always the one that closes first.
  httpServer.keepAliveTimeout = 125_000;
  httpServer.headersTimeout = 126_000;
  renditions.start();
  httpServer.listen(port, listenHost, () => {
    console.log(`INChat listening at http://${listenHost}:${port}`);
    console.log(hosted ? `Postgres database, ${mediaStore.kind} media, broadcast live updates` : `SQLite database: ${databasePath}`);
  });
}

export default app;
