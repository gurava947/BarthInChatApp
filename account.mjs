// Account things that follow a person to every device: the public profile, preferences, notifications
// to closed apps, and two-factor sign-in.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createPush } from "./server/push.mjs";
import { createPasskeys } from "./server/passkeys.mjs";

const day = 86_400_000;
const trustDays = 30;
const recoveryWaitMs = 3 * day;
const maximumFailures = 5;
const lockMs = 15 * 60_000;
const trustCookie = "inchat_trust";
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const codeLetters = "abcdefghjkmnpqrstuvwxyz23456789";

const now = () => new Date().toISOString();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function toBase32(bytes) {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((chunk) => base32[parseInt(chunk.padEnd(5, "0"), 2)]).join("");
}

function fromBase32(text) {
  let bits = "";
  for (const letter of text) bits += base32.indexOf(letter).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((chunk) => parseInt(chunk, 2)));
}

/** The six digits an authenticator app shows during one 30-second step (RFC 6238). */
export function totpCode(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const sameText = (first, second) => first.length === second.length && timingSafeEqual(Buffer.from(first), Buffer.from(second));

/** A person who signs in with a phone number has no email. Their account is kept under the number written like an
    address that can never get mail (919876543210@phone.invalid). It is not shown and no search finds it. */
export const phoneEmailDomain = "@phone.invalid";

/** The link of a personal channel: http or https, a real host name, no password in it, at most 300 characters. Null when it is not one. */
function channelLink(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : "https://" + text); } catch { return null; }
  const real = ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && /^[^.]+(\.[^.]+)+$/.test(url.hostname);
  return real && url.href.length <= 300 ? url.href : null;
}

export function createAccount({ database, keepAlive }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      username TEXT UNIQUE,
      bio TEXT NOT NULL DEFAULT '',
      pronouns TEXT NOT NULL DEFAULT '',
      avatar_media_id TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_prefs (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prefs_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS two_factor (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      secret TEXT,
      pending_secret TEXT,
      enabled_at TEXT,
      last_step INTEGER NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      code_salt TEXT,
      skipped_factors TEXT,
      recovery_at TEXT
    );
    CREATE TABLE IF NOT EXISTS two_factor_codes (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      PRIMARY KEY (user_id, code_hash)
    );
    CREATE TABLE IF NOT EXISTS two_factor_sessions (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      verified_at TEXT NOT NULL,
      PRIMARY KEY (user_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS trusted_devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      agent TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS event_reminders (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      remind_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS contact_matches (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, person_id)
    );
  `);
  const push = createPush({ database, keepAlive });

  // ---------- Profiles ----------
  // Colours, reply icon, birthday, phone number and the personal channel came later.
  const profileColumns = new Set(database.prepare("PRAGMA table_info(profiles)").all().map((column) => column.name));
  for (const column of ["name_color", "cover_color", "reply_icon", "birthday", "phone", "channel_title", "channel_url"]) {
    if (!profileColumns.has(column)) database.exec(`ALTER TABLE profiles ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
  const profileSql = "SELECT user_id AS userId, username, bio, pronouns, avatar_media_id AS avatarMediaId, name_color AS nameColor, cover_color AS coverColor, reply_icon AS replyIcon, birthday, phone FROM profiles";
  const profileRows = database.prepare(profileSql);
  /** The statement that reads every profile, for readMany (server/reads.mjs). */
  const profileQuery = () => [profileSql, []];
  /** Set by register: whether a privacy rule lets one person see something of another. */
  let allowed = (_ownerId, _viewerId, _rule) => false;
  const avatarUrl = (mediaId, viewerId) => mediaId ? `/api/media/${encodeURIComponent(mediaId)}?userId=${encodeURIComponent(viewerId)}` : "";
  /** Everyone's username, bio and photo, by account. `rows` are the rows of profileQuery when the caller has read them already. */
  const profiles = (viewerId, rows = profileRows.all()) => new Map(rows.map((row) => {
    const sees = (rule) => row.userId === viewerId || allowed(row.userId, viewerId, rule);
    return [row.userId, {
      username: row.username ?? "", bio: row.bio, pronouns: row.pronouns, avatarUrl: avatarUrl(row.avatarMediaId, viewerId),
      nameColor: row.nameColor ?? "", coverColor: row.coverColor ?? "", replyIcon: row.replyIcon ?? "",
      birthday: row.birthday && sees("birthday") ? row.birthday : "",
      phone: row.phone && sees("phone") ? row.phone : "",
    }];
  }));

  const channelRow = database.prepare("SELECT channel_title AS title, channel_url AS url FROM profiles WHERE user_id = ?");
  /** The personal channel of a profile: a name and a link. It is left out for people the bio rule keeps out. */
  function channelOf(ownerId, viewerId, row = channelRow.get(ownerId)) {
    const shown = Boolean(row?.url) && (ownerId === viewerId || allowed(ownerId, viewerId, "bio"));
    return { channelTitle: shown ? row.title : "", channelUrl: shown ? row.url : "" };
  }

  // ---------- Usernames ----------
  const usernameOf = database.prepare("SELECT username FROM profiles WHERE user_id = ?");
  const usernameOwner = database.prepare("SELECT user_id AS userId FROM profiles WHERE username = ?");
  /** Gives an account a free username made from its name, so nobody has to be known by their email address. */
  function giveUsername(userId, name) {
    const known = usernameOf.get(userId)?.username;
    if (known) return known;
    const base = String(name ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}._]/gu, "").replace(/^[._]+|[._]+$/g, "").slice(0, 24) || "member";
    for (let number = 1; number < 10_000; number += 1) {
      const username = number === 1 ? base : `${base}${number}`;
      if (usernameOwner.get(username)) continue;
      try {
        database.prepare(`
          INSERT INTO profiles (user_id, username, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET username = excluded.username
        `).run(userId, username, now());
        return username;
      } catch { /* someone took it a moment ago: try the next one */ }
    }
    return "";
  }
  for (const person of database.prepare(`
    SELECT users.id, users.name FROM users LEFT JOIN profiles ON profiles.user_id = users.id
    WHERE profiles.username IS NULL AND users.email NOT LIKE '%@groups.invalid'
  `).all()) giveUsername(person.id, person.name);

  /** The number a person signed up with goes on their profile, unless it already holds one. Who sees it, and whether
      contacts find them by it, is still up to their privacy settings. */
  function givePhone(userId, phone) {
    database.prepare("UPDATE profiles SET phone = ? WHERE user_id = ? AND phone = ''").run(phone, userId);
  }

  /** The address of someone's profile photo for one viewer, as far as they show it to that person. */
  const faceOf = (ownerId, viewerId) => {
    const mediaId = database.prepare("SELECT avatar_media_id AS id FROM profiles WHERE user_id = ?").get(ownerId)?.id;
    return mediaId && allowed(ownerId, viewerId, "photo") ? `${avatarUrl(mediaId, viewerId)}&w=160` : "";
  };
  /** Whose profile photo this file is, if it is one. */
  const avatarOwner = (mediaId) => database.prepare("SELECT user_id AS id FROM profiles WHERE avatar_media_id = ?").get(mediaId)?.id ?? "";

  // ---------- Preferences ----------
  const prefsRow = database.prepare("SELECT prefs_json AS json, updated_at AS updatedAt FROM user_prefs WHERE user_id = ?");
  const prefsOf = (userId) => {
    try { return JSON.parse(prefsRow.get(userId)?.json ?? "{}") ?? {}; } catch { return {}; }
  };

  // ---------- Notifications ----------
  /** True during the quiet hours a person set, in the time zone of the device being notified. */
  function quietNow(sleep, timeZone) {
    if (!sleep?.on || sleep.start === sleep.end) return false;
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", weekday: "short" })
      .formatToParts(new Date()).map((part) => [part.type, part.value]));
    const time = `${parts.hour}:${parts.minute}`;
    const today = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
    const days = Array.isArray(sleep.days) ? sleep.days : [];
    if (sleep.start < sleep.end) return time >= sleep.start && time < sleep.end && days.includes(today);
    return (time >= sleep.start && days.includes(today)) || (time < sleep.end && days.includes((today + 6) % 7));
  }

  /** Sends a notification to every device of an account, unless that person switched this kind off. */
  function notify(userId, kind, payload, options = {}) {
    const { notifications = {}, messagePreview, messageSound, language } = prefsOf(userId);
    const important = kind === "call" || kind === "security";
    if (notifications.paused && !important && !(Date.parse(notifications.pausedUntil) <= Date.now())) return;
    if (Array.isArray(notifications.off) && notifications.off.includes(kind)) return;
    if (notifications.messagesOnly && !["messages", "requests", "call", "security", "events"].includes(kind)) return;
    const body = kind === "messages" && messagePreview === false ? "New message" : payload.body;
    // Settings › Devices › Ring for calls: a device switched off there gets no call alerts.
    let quiet = new Set();
    if (kind === "call") {
      try { quiet = new Set(database.prepare("SELECT id FROM sign_ins WHERE user_id = ? AND calls = 0").all(userId).map((row) => row.id)); } catch { /* no device list yet */ }
    }
    const note = { ...payload, kind, body: String(body ?? "").slice(0, 180), ...(language === "te" && { lang: "te" }), ...(kind === "messages" && messageSound === false && { silent: true }) };
    // Each device gets a key of its own for the buttons of a message.
    push.send(userId, kind !== "messages" || !payload.messageId ? note : ({ deviceId }) => ({ ...note, userId, device: deviceId ?? "", token: answerToken({ userId, device: deviceId ?? "", chatId: payload.chatId, messageId: payload.messageId }) }), {
      ...options,
      allow: (target) => {
        if (target.deviceId && quiet.has(target.deviceId)) return false;
        try { return important || !quietNow(notifications.sleep, target.timeZone); } catch { return true; }
      },
    });
  }

  const signed = (text) => createHmac("sha256", push.signingKey().export({ type: "pkcs8", format: "der" })).update(text).digest("base64url");
  const declineToken = (callId, userId) => signed(`${callId}:${userId}`);
  const answerToken = ({ userId, device, chatId, messageId }) => signed(`answer:${userId}:${device}:${chatId}:${messageId}`);
  /** Who presses a button of a message's notification: nobody is signed in there, so the key it was sent with speaks for one device and one message. */
  function whoAnswers({ userId, device, chatId, messageId, token } = {}) {
    if (![userId, device, chatId, token].every((value) => typeof value === "string") || !Number.isSafeInteger(messageId)) return null;
    if (!sameText(token, answerToken({ userId, device, chatId, messageId }))) return null;
    if (device && database.prepare("SELECT 1 FROM sign_ins WHERE id = ? AND user_id = ? AND ended_at IS NULL").get(device, userId) === undefined) return null;
    return { userId, chatId, messageId };
  }
  const validDecline = (callId, userId, token) => typeof token === "string" && sameText(token, declineToken(callId, userId));

  // ---------- Two-factor sign-in ----------
  const factorRow = database.prepare(`
    SELECT secret, pending_secret AS pendingSecret, enabled_at AS enabledAt, last_step AS lastStep, failures,
      locked_until AS lockedUntil, code_salt AS codeSalt, skipped_factors AS skippedFactors, recovery_at AS recoveryAt
    FROM two_factor WHERE user_id = ?
  `);
  const setFactor = (userId, values) => {
    database.prepare("INSERT OR IGNORE INTO two_factor (user_id) VALUES (?)").run(userId);
    for (const [column, value] of Object.entries(values)) database.prepare(`UPDATE two_factor SET ${column} = ? WHERE user_id = ?`).run(value, userId);
  };
  /** One name per sign-in: Supabase's, or the one inside a key INChat made itself (server/devices.mjs). */
  const sessionKey = (claims, token) => token?.startsWith("ist_") ? `link:${token.slice(4).split(".")[0]}` : typeof claims?.session_id === "string" && claims.session_id ? claims.session_id : sha256(token ?? "").slice(0, 32);
  const skippedOf = (row) => { try { return JSON.parse(row?.skippedFactors ?? "[]"); } catch { return []; } };
  const supabaseFactors = (authUser) => (authUser?.factors ?? []).filter((factor) => factor.factor_type === "totp" && factor.status === "verified").map((factor) => factor.id);

  /** Which second step an account needs: none, an authenticator set up in INChat, or an older one kept by Supabase. */
  function secondStep(userId, authUser, row = userId ? factorRow.get(userId) : null) {
    if (row?.enabledAt) return "app";
    const skipped = skippedOf(row);
    return supabaseFactors(authUser).some((id) => !skipped.includes(id)) ? "supabase" : "";
  }

  const cookieOf = (header, name) => (header ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
  function trustedDevice(userId, cookieHeader) {
    const [id, secret] = cookieOf(cookieHeader, trustCookie).split(".");
    if (!id || !secret) return null;
    const row = database.prepare("SELECT id, token_hash AS tokenHash, expires_at AS expiresAt FROM trusted_devices WHERE id = ? AND user_id = ?").get(id, userId);
    return row && row.expiresAt > now() && sameText(row.tokenHash, sha256(secret)) ? row : null;
  }

  /** True when this sign-in has passed the second step, or the account has none. */
  function assured({ userId, authUser, claims, token, cookieHeader, factor }) {
    // `factor`: the account's two_factor row when the caller has read it already (null: it has none).
    if (!secondStep(userId, authUser, factor) || claims?.aal === "aal2") return true;
    if (!userId) return false;
    const session = sessionKey(claims, token);
    if (database.prepare("SELECT 1 FROM two_factor_sessions WHERE user_id = ? AND session_id = ?").get(userId, session)) return true;
    if (!trustedDevice(userId, cookieHeader)) return false;
    markVerified(userId, session);
    return true;
  }

  const markVerified = (userId, session) => database.prepare("INSERT OR IGNORE INTO two_factor_sessions (user_id, session_id, verified_at) VALUES (?, ?, ?)").run(userId, session, now());

  function trustDevice(userId, agent, response) {
    const id = randomBytes(9).toString("base64url");
    const secret = randomBytes(24).toString("base64url");
    database.prepare("DELETE FROM trusted_devices WHERE expires_at <= ?").run(now());
    database.prepare("INSERT INTO trusted_devices (id, user_id, token_hash, agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, userId, sha256(secret), agent.slice(0, 300), now(), new Date(Date.now() + trustDays * day).toISOString());
    response.append("Set-Cookie", `${trustCookie}=${id}.${secret}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${trustDays * 86_400}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  }

  const codeHash = (code, salt) => scryptSync(code, salt, 24).toString("base64url");
  const passkeys = createPasskeys({ database });
  function newBackupCodes(userId) {
    const salt = randomBytes(16).toString("base64url");
    const codes = Array.from({ length: 10 }, () => {
      const text = Array.from(randomBytes(8), (byte) => codeLetters[byte % codeLetters.length]).join("");
      return `${text.slice(0, 4)}-${text.slice(4)}`;
    });
    setFactor(userId, { code_salt: salt });
    database.prepare("DELETE FROM two_factor_codes WHERE user_id = ?").run(userId);
    for (const code of codes) database.prepare("INSERT INTO two_factor_codes (user_id, code_hash) VALUES (?, ?)").run(userId, codeHash(code, salt));
    return codes;
  }

  const tooMany = (row) => row?.lockedUntil && row.lockedUntil > now();
  function failed(userId, row) {
    const failures = (row?.failures ?? 0) + 1;
    const locked = failures >= maximumFailures;
    setFactor(userId, { failures: locked ? 0 : failures, locked_until: locked ? new Date(Date.now() + lockMs).toISOString() : null });
  }

  /** Checks a six-digit app code (each works once) or a backup code (each works once). */
  function checkCode(userId, input, { secret, backup = true } = {}) {
    const row = factorRow.get(userId);
    const code = String(input ?? "").trim().toLowerCase().replace(/[\s-]/g, "");
    if (tooMany(row)) return { ok: false, error: "Too many wrong codes. Wait 15 minutes and try again.", status: 429 };
    const key = secret ?? row?.secret;
    if (/^\d{6}$/.test(code) && key) {
      const current = Math.floor(Date.now() / 30_000);
      for (const step of [current, current - 1, current + 1]) {
        if (step > (row?.lastStep ?? 0) && sameText(totpCode(key, step), code)) {
          setFactor(userId, { last_step: step, failures: 0, locked_until: null });
          return { ok: true };
        }
      }
    } else if (backup && /^[a-z0-9]{8}$/.test(code) && row?.codeSalt) {
      const hash = codeHash(`${code.slice(0, 4)}-${code.slice(4)}`, row.codeSalt);
      if (database.prepare("DELETE FROM two_factor_codes WHERE user_id = ? AND code_hash = ?").run(userId, hash).changes) {
        setFactor(userId, { failures: 0, locked_until: null });
        return { ok: true, backup: true };
      }
    }
    failed(userId, row);
    return { ok: false, error: "That code is not right. Check it and try again.", status: 400 };
  }

  function turnOff(userId, authUser) {
    setFactor(userId, { secret: null, pending_secret: null, enabled_at: null, last_step: 0, recovery_at: null, skipped_factors: JSON.stringify(supabaseFactors(authUser)) });
    passkeys.removeAll(userId);
    for (const table of ["two_factor_codes", "two_factor_sessions", "trusted_devices"]) database.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
  }

  // ---------- Reminders ----------
  function setReminder(messageId, userId, at) {
    if (!at) database.prepare("DELETE FROM event_reminders WHERE message_id = ? AND user_id = ?").run(messageId, userId);
    else database.prepare(`
      INSERT INTO event_reminders (message_id, user_id, remind_at) VALUES (?, ?, ?)
      ON CONFLICT(message_id, user_id) DO UPDATE SET remind_at = excluded.remind_at
    `).run(messageId, userId, at);
  }
  function dueReminders() {
    const due = database.prepare(`
      SELECT event_reminders.message_id AS messageId, event_reminders.user_id AS userId, messages.metadata_json AS json
      FROM event_reminders JOIN messages ON messages.id = event_reminders.message_id
      WHERE event_reminders.remind_at <= ?
    `).all(now());
    for (const row of due) {
      database.prepare("DELETE FROM event_reminders WHERE message_id = ? AND user_id = ?").run(row.messageId, row.userId);
    }
    return due.flatMap((row) => {
      try {
        const event = JSON.parse(row.json);
        // An event that already began an hour ago needs no reminder.
        return Date.parse(event.startsAt) < Date.now() - 3_600_000 ? [] : [{ messageId: row.messageId, userId: row.userId, title: String(event.title), startsAt: event.startsAt }];
      } catch {
        return [];
      }
    });
  }

  // ---------- Routes ----------
  function register({ app, authEnabled, emitUserChange, claimsOf, audienceOf, declineCall, freshSignIn, allows }) {
    if (allows) allowed = allows;
    const actor = (request) => request.authenticatedLocalUserId ?? (authEnabled ? "" : request.body?.userId ?? request.query.userId ?? "");
    const known = (request, response) => {
      const userId = actor(request);
      // A signed-in request was matched to its account row by the check that let it in: asking again would cost a round trip.
      if (userId && (request.authenticatedLocalUserId === userId || database.prepare("SELECT 1 FROM users WHERE id = ?").get(userId))) return userId;
      response.status(400).json({ error: "A valid account is required." });
      return "";
    };

    app.put("/api/profile", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const text = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
      const { avatarMediaId } = request.body;
      const name = text(request.body.name, 60);
      if (request.body.name !== undefined && !name) return response.status(400).json({ error: "Enter your name.", field: "name" });
      // What is not sent stays as it is.
      const before = database.prepare("SELECT bio, pronouns FROM profiles WHERE user_id = ?").get(userId);
      const kept = (key, limit) => request.body[key] === undefined ? before?.[key] ?? "" : text(request.body[key], limit);
      // Left empty, the username stays as it is.
      const username = text(request.body.username, 30).toLowerCase() || usernameOf.get(userId)?.username || "";
      if (username && !/^[\p{L}\p{M}\p{N}._]{1,30}$/u.test(username)) return response.status(400).json({ error: "Usernames can use letters, numbers, dots and underscores.", field: "username" });
      if (username && database.prepare("SELECT 1 FROM profiles WHERE username = ? AND user_id != ?").get(username, userId)) {
        return response.status(409).json({ error: "That username is taken. Try another one.", field: "username" });
      }
      const previous = database.prepare("SELECT avatar_media_id AS mediaId FROM profiles WHERE user_id = ?").get(userId)?.mediaId ?? null;
      let mediaId = previous;
      if (avatarMediaId === null) mediaId = null;
      else if (typeof avatarMediaId === "string") {
        const file = database.prepare("SELECT id FROM media_files WHERE id = ? AND owner_id = ? AND mime_type LIKE 'image/%'").get(avatarMediaId, userId);
        if (!file) return response.status(404).json({ error: "Upload the photo again." });
        mediaId = file.id;
      }
      database.prepare(`
        INSERT INTO profiles (user_id, username, bio, pronouns, avatar_media_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET username = excluded.username, bio = excluded.bio, pronouns = excluded.pronouns,
          avatar_media_id = excluded.avatar_media_id, updated_at = excluded.updated_at
      `).run(userId, username || null, kept("bio", 300), kept("pronouns", 30), mediaId, now());
      if (name) database.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, userId);
      // Colours, reply icon, birthday and phone: what is not sent stays; "" clears.
      const extra = {};
      // A colour is "#rrggbb", or two of them with a comma between for a gradient. A profile colour may carry up to four icons after a "+".
      const color = (value) => /^#[0-9a-f]{6}(,#[0-9a-f]{6})?$/i.test(value) ? value.toLowerCase() : "";
      const emoji = (value) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value.slice(0, 200))].map((part) => part.segment).filter((part) => /\p{Extended_Pictographic}/u.test(part)).slice(0, 4).join("");
      if (typeof request.body.nameColor === "string") extra.name_color = color(request.body.nameColor);
      if (typeof request.body.coverColor === "string") {
        const [flat, ...marks] = request.body.coverColor.split("+");
        const icons = emoji(marks.join(""));
        extra.cover_color = color(flat) ? color(flat) + (icons ? `+${icons}` : "") : "";
      }
      // The reply icon is one emoji, or a pack of up to four.
      if (typeof request.body.replyIcon === "string") extra.reply_icon = emoji(request.body.replyIcon);
      if (typeof request.body.birthday === "string") extra.birthday = /^(\d{4}-|--)(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(request.body.birthday) && (request.body.birthday.startsWith("--") || Date.parse(request.body.birthday) < Date.now()) ? request.body.birthday : "";
      if (typeof request.body.phone === "string") {
        const phone = request.body.phone.replace(/[^\d+ ()-]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
        if (phone && (phone.replace(/\D/g, "").length < 6 || /\+/.test(phone.slice(1)))) return response.status(400).json({ error: "That phone number does not look right.", field: "phone" });
        extra.phone = phone;
      }
      // The personal channel is a name and a link, saved together. A link alone takes the name of its site, and a name alone is refused.
      if (typeof request.body.channelTitle === "string" || typeof request.body.channelUrl === "string") {
        const kept = channelRow.get(userId);
        const link = typeof request.body.channelUrl === "string" ? channelLink(request.body.channelUrl) : kept?.url ?? "";
        const title = typeof request.body.channelTitle === "string" ? request.body.channelTitle.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 40) : kept?.title ?? "";
        if (link === null) return response.status(400).json({ error: "That link does not look right. Use an address like https://example.com/page.", field: "channelUrl" });
        if (title && !link) return response.status(400).json({ error: "Add the link of your channel too.", field: "channelUrl" });
        extra.channel_url = link;
        extra.channel_title = link ? title || new URL(link).hostname.replace(/^www\./, "") : "";
      }
      for (const [column, value] of Object.entries(extra)) database.prepare(`UPDATE profiles SET ${column} = ? WHERE user_id = ?`).run(value, userId);
      if (previous && previous !== mediaId) request.app.locals.dropMedia?.(previous, userId);
      emitUserChange(audienceOf(userId), "profile", { profileId: userId });
      response.json({ profile: profiles(userId).get(userId) });
    });

    // Finding someone by their email address: only a whole address finds anyone, and only so many times.
    const lookups = new Map();
    app.get("/api/people/by-email", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const email = String(request.query.email ?? "").trim().toLowerCase().slice(0, 254);
      const recent = (lookups.get(userId) ?? []).filter((at) => at > Date.now() - 60_000);
      if (recent.length >= 20) return response.status(429).json({ error: "Too many searches. Wait a minute and try again." });
      if (lookups.size > 5000) lookups.clear();
      lookups.set(userId, [...recent, Date.now()]);
      const person = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith("@groups.invalid") && !email.endsWith(phoneEmailDomain)
        ? database.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE AND id != ?").get(email, userId) : null;
      response.json({ id: person && allows(person.id, userId, "email") ? person.id : null });
    });

    // Finding people from the contacts on a phone. Each person decides whether their email or number may find them. The
    // contacts themselves are not kept, only who was found: those people are suggested, and see this person suggested too.
    const contactLookups = new Map();
    const digitsOf = (value) => String(value ?? "").replace(/\D/g, "");
    /** With or without a country code, a number is the same number. */
    const phoneKey = (digits) => digits.slice(-10);
    app.post("/api/people/from-contacts", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const list = (value) => Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 5000) : [];
      const emails = new Set(list(request.body?.emails).map((email) => email.trim().toLowerCase().slice(0, 254)).filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith("@groups.invalid") && !email.endsWith(phoneEmailDomain)));
      const phones = new Set(list(request.body?.phones).map(digitsOf).filter((digits) => digits.length >= 6 && digits.length <= 15).map(phoneKey));
      if (!emails.size && !phones.size) return response.json({ ids: [] });
      const recent = (contactLookups.get(userId) ?? []).filter((at) => at > Date.now() - 3_600_000);
      if (recent.length >= 10) return response.status(429).json({ error: "Too many searches. Wait an hour and try again." });
      if (contactLookups.size > 5000) contactLookups.clear();
      contactLookups.set(userId, [...recent, Date.now()]);
      const ids = new Set();
      if (emails.size) {
        for (const row of database.prepare("SELECT id, email FROM users WHERE id != ?").all(userId)) {
          if (emails.has(row.email.toLowerCase()) && allows(row.id, userId, "email")) ids.add(row.id);
        }
      }
      if (phones.size) {
        for (const row of database.prepare("SELECT user_id AS id, phone FROM profiles WHERE phone != '' AND user_id != ?").all(userId)) {
          const digits = digitsOf(row.phone);
          if (digits.length >= 6 && phones.has(phoneKey(digits)) && allows(row.id, userId, "findByPhone")) ids.add(row.id);
        }
      }
      // The whole address book takes the place of what was found before; a few chosen contacts are added to it.
      if (request.body?.all === true) database.prepare("DELETE FROM contact_matches WHERE owner_id = ?").run(userId);
      const keep = database.prepare("INSERT OR IGNORE INTO contact_matches (owner_id, person_id, created_at) VALUES (?, ?, ?)");
      for (const id of ids) keep.run(userId, id, now());
      response.json({ ids: [...ids] });
    });
    app.delete("/api/people/from-contacts", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      database.prepare("DELETE FROM contact_matches WHERE owner_id = ?").run(userId);
      response.json({ ok: true });
    });

    app.get("/api/prefs", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const row = prefsRow.get(userId);
      let prefs = {};
      try { prefs = JSON.parse(row?.json ?? "{}") ?? {}; } catch { /* none saved yet */ }
      response.json({ prefs, updatedAt: row?.updatedAt ?? null });
    });
    app.put("/api/prefs", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const { prefs } = request.body;
      if (!prefs || typeof prefs !== "object" || Array.isArray(prefs) || JSON.stringify(prefs).length > 100_000) return response.status(400).json({ error: "These settings could not be saved." });
      const updatedAt = now();
      database.prepare(`
        INSERT INTO user_prefs (user_id, prefs_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET prefs_json = excluded.prefs_json, updated_at = excluded.updated_at
      `).run(userId, JSON.stringify({ ...prefsOf(userId), ...prefs }), updatedAt);
      emitUserChange([userId], "prefs", { source: String(request.body.source ?? "").slice(0, 60) });
      response.json({ updatedAt });
    });

    app.get("/api/push/key", (_request, response) => response.json({ key: push.publicKey() }));
    app.post("/api/push/subscribe", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      let timeZone = "UTC";
      try { timeZone = new Intl.DateTimeFormat("en", { timeZone: String(request.body.timeZone) }).resolvedOptions().timeZone; } catch { /* keep UTC */ }
      if (!push.subscribe(userId, request.body.subscription, timeZone, request.deviceId)) return response.status(400).json({ error: "This browser's notification service is not supported." });
      response.status(201).json({ subscribed: true });
    });
    app.post("/api/push/unsubscribe", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      push.unsubscribe(userId, request.body.endpoint);
      response.json({ subscribed: false });
    });
    app.post("/api/push/test", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      push.send(userId, { kind: "test", title: "INChat", body: "Notifications are working on this device.", tag: "test", url: "/" }, { ttl: 60, urgent: true });
      response.json({ sent: true });
    });
    // "Decline" on a call notification works without opening INChat; the token came inside that notification.
    app.post("/api/push/decline", (request, response) => {
      const { callId, userId, token } = request.body ?? {};
      if (typeof callId !== "string" || typeof userId !== "string" || !validDecline(callId, userId, token)) return response.status(403).json({ error: "This call cannot be declined." });
      declineCall(callId, userId);
      response.json({ declined: true });
    });

    // --- Two-factor ---
    const status = (request, userId) => {
      const row = factorRow.get(userId);
      const trusted = trustedDevice(userId, request.get("cookie"));
      return {
        method: secondStep(userId, request.authenticatedSupabaseUser) || null,
        codesLeft: Number(database.prepare("SELECT COUNT(*) AS count FROM two_factor_codes WHERE user_id = ?").get(userId).count),
        recoveryAt: row?.recoveryAt ?? null,
        passkeys: passkeys.listOf(userId),
        trusted: database.prepare("SELECT id, agent, created_at AS createdAt, expires_at AS expiresAt FROM trusted_devices WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC").all(userId, now())
          .map((device) => ({ ...device, current: device.id === trusted?.id })),
      };
    };
    const session = (request) => sessionKey(claimsOf(request.authenticatedAccessToken ?? ""), request.authenticatedAccessToken);

    app.get("/api/two-factor", (request, response) => {
      const userId = known(request, response);
      if (userId) response.json(status(request, userId));
    });
    app.post("/api/two-factor/setup", async (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      // A borrowed phone must not be able to lock its owner out.
      if (!await freshSignIn(request)) return response.status(403).json({ error: "First confirm that it is you.", code: "confirm_identity" });
      if (secondStep(userId, request.authenticatedSupabaseUser)) return response.status(409).json({ error: "Two-factor sign-in is already on." });
      const secret = toBase32(randomBytes(20));
      setFactor(userId, { pending_secret: secret });
      const email = database.prepare("SELECT email FROM users WHERE id = ?").get(userId).email;
      response.json({ secret, uri: `otpauth://totp/${encodeURIComponent(`INChat:${email}`)}?secret=${secret}&issuer=INChat&algorithm=SHA1&digits=6&period=30` });
    });
    app.post("/api/two-factor/enable", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const secret = factorRow.get(userId)?.pendingSecret;
      if (!secret) return response.status(409).json({ error: "Start again and scan the new code." });
      const result = checkCode(userId, request.body.code, { secret, backup: false });
      if (!result.ok) return response.status(result.status).json({ error: result.error });
      setFactor(userId, { secret, pending_secret: null, enabled_at: now(), recovery_at: null });
      markVerified(userId, session(request));
      notify(userId, "security", { title: "Two-factor sign-in is on", body: "INChat now asks for a code when you sign in.", tag: "security", url: "/?open=settings" });
      response.json({ codes: newBackupCodes(userId) });
    });
    app.post("/api/two-factor/codes", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const step = secondStep(userId, request.authenticatedSupabaseUser);
      if (!step) return response.status(409).json({ error: "Turn on two-factor sign-in first." });
      // An older Supabase authenticator was already checked when this session signed in.
      const result = step === "supabase" ? { ok: claimsOf(request.authenticatedAccessToken ?? "")?.aal === "aal2", status: 403, error: "Sign in with your authenticator code first." } : checkCode(userId, request.body.code);
      if (!result.ok) return response.status(result.status).json({ error: result.error });
      response.json({ codes: newBackupCodes(userId) });
    });
    app.post("/api/two-factor/disable", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      const result = checkCode(userId, request.body.code);
      if (!result.ok) return response.status(result.status).json({ error: result.error });
      turnOff(userId, request.authenticatedSupabaseUser);
      notify(userId, "security", { title: "Two-factor sign-in is off", body: "INChat no longer asks for a code when you sign in.", tag: "security", url: "/?open=settings" });
      response.json({ disabled: true });
    });
    app.delete("/api/two-factor/trusted/:id", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      if (request.params.id === "all") database.prepare("DELETE FROM trusted_devices WHERE user_id = ?").run(userId);
      else database.prepare("DELETE FROM trusted_devices WHERE id = ? AND user_id = ?").run(request.params.id, userId);
      response.json(status(request, userId));
    });
    app.delete("/api/two-factor/recovery", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      setFactor(userId, { recovery_at: null });
      response.json(status(request, userId));
    });

    // --- A fingerprint or face in the place of the code (server/passkeys.mjs) ---
    const siteOf = (request) => {
      const host = request.get("host") ?? "";
      const site = host.replace(/:\d+$/, "");
      return { site, origin: `${/^(localhost|127\.0\.0\.1)$/.test(site) ? "http" : "https"}://${host}` };
    };
    app.post("/api/two-factor/passkeys/options", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      if (secondStep(userId, request.authenticatedSupabaseUser) !== "app") return response.status(409).json({ error: "Turn on two-factor sign-in first." });
      // A borrowed phone must not be able to let itself in for good.
      const result = checkCode(userId, request.body.code);
      if (!result.ok) return response.status(result.status).json({ error: result.error });
      const { email, name } = database.prepare("SELECT email, name FROM users WHERE id = ?").get(userId);
      response.json({ publicKey: passkeys.makeOptions({ userId, sessionId: session(request), site: siteOf(request).site, name: email, label: name }) });
    });
    app.post("/api/two-factor/passkeys", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      if (secondStep(userId, request.authenticatedSupabaseUser) !== "app") return response.status(409).json({ error: "Turn on two-factor sign-in first." });
      const problem = passkeys.add(request.body.credential, { userId, sessionId: session(request), ...siteOf(request), name: request.body.name });
      if (problem) return response.status(400).json({ error: problem });
      notify(userId, "security", { title: "A fingerprint or face was added", body: "It can now be used to sign in to INChat on a new device.", tag: "security", url: "/?open=settings" });
      response.status(201).json(status(request, userId));
    });
    app.delete("/api/two-factor/passkeys/:id", (request, response) => {
      const userId = known(request, response);
      if (!userId) return;
      if (!passkeys.remove(userId, request.params.id)) return response.status(404).json({ error: "It is already gone." });
      response.json(status(request, userId));
    });

    // These run before the second step is done; the first step (the password) already is.
    app.post("/api/two-factor/passkey/options", (request, response) => {
      const userId = request.unverifiedUserId ?? actor(request);
      if (!userId) return response.status(401).json({ error: "Sign in to continue." });
      response.json({ publicKey: passkeys.askOptions({ userId, sessionId: session(request), site: siteOf(request).site }) });
    });
    app.post("/api/two-factor/passkey/verify", (request, response) => {
      const userId = request.unverifiedUserId ?? actor(request);
      if (!userId) return response.status(401).json({ error: "Sign in to continue." });
      if (!passkeys.check(request.body.credential, { userId, sessionId: session(request), ...siteOf(request) })) return response.status(400).json({ error: "That did not work. Try again, or type the code." });
      markVerified(userId, session(request));
      if (request.body.trust === true) trustDevice(userId, request.get("user-agent") ?? "Unknown device", response);
      response.json({ verified: true, usedBackupCode: false, codesLeft: 0 });
    });
    app.post("/api/two-factor/verify", (request, response) => {
      const userId = request.unverifiedUserId ?? actor(request);
      if (!userId) return response.status(401).json({ error: "Sign in to continue." });
      const result = checkCode(userId, request.body.code);
      if (!result.ok) return response.status(result.status).json({ error: result.error });
      markVerified(userId, session(request));
      if (request.body.trust === true) trustDevice(userId, request.get("user-agent") ?? "Unknown device", response);
      const left = Number(database.prepare("SELECT COUNT(*) AS count FROM two_factor_codes WHERE user_id = ?").get(userId).count);
      response.json({ verified: true, usedBackupCode: Boolean(result.backup), codesLeft: left });
    });
    app.post("/api/two-factor/recovery", (request, response) => {
      const userId = request.unverifiedUserId ?? actor(request);
      if (!userId) return response.status(401).json({ error: "Sign in to continue." });
      const row = factorRow.get(userId);
      if (row?.recoveryAt && row.recoveryAt <= now()) {
        turnOff(userId, request.authenticatedSupabaseUser);
        return response.json({ done: true });
      }
      if (!row?.recoveryAt) {
        setFactor(userId, { recovery_at: new Date(Date.now() + recoveryWaitMs).toISOString() });
        notify(userId, "security", { title: "Someone asked to turn off two-factor sign-in", body: "If this was not you, open INChat › Settings and cancel it, then change your password.", tag: "security", url: "/?open=settings" }, { urgent: true });
        emitUserChange([userId], "security");
      }
      response.json({ done: false, readyAt: factorRow.get(userId).recoveryAt });
    });
  }

  return { register, profileQuery, profiles, channelOf, giveUsername, givePhone, avatarOwner, avatarUrl, faceOf, whoAnswers, prefsOf, notify, declineToken, assured, secondStep, sessionKey, markVerified, setReminder, dueReminders };
}
