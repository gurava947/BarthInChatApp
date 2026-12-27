// Where an account is signed in. Every sign-in is one row: its owner can see it, sign it out from anywhere at
// once, hears about a new one, and can sign in on a computer by scanning a picture with a phone that already is.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createReader } from "./reads.mjs";

const minute = 60_000;
const day = 86_400_000;
const linkLife = 2 * minute;
const linksPerMinute = 12;
/** How long a sign-in may go unused before it ends by itself. */
export const unusedChoices = [7, 30, 90, 180, 365];

const now = () => new Date().toISOString();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const sameText = (first, second) => first.length === second.length && timingSafeEqual(Buffer.from(first), Buffer.from(second));
const secretText = (bytes = 24) => randomBytes(bytes).toString("base64url");

/** "Chrome on Windows", from what a browser says about itself. */
export function deviceName(agent) {
  const text = String(agent ?? "");
  const browsers = [[/Edg(A|iOS)?\//, "Edge"], [/OPR\/|Opera/, "Opera"], [/SamsungBrowser/, "Samsung Internet"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]];
  const systems = [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Macintosh|Mac OS/, "Mac"], [/CrOS/, "Chromebook"], [/Linux/, "Linux"]];
  const find = (list, otherwise) => list.find(([pattern]) => pattern.test(text))?.[1] ?? otherwise;
  const system = find(systems, "");
  return `${find(browsers, "A browser")}${system ? ` on ${system}` : ""}`;
}

/** The city and country the request came from, when the host knows them. */
function placeOf(request) {
  const read = (name) => { try { return decodeURIComponent(request.get(name) ?? ""); } catch { return ""; } };
  const code = read("x-vercel-ip-country");
  let country = code;
  try { if (/^[A-Z]{2}$/.test(code)) country = new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { /* keep the code */ }
  return [read("x-vercel-ip-city"), country].filter(Boolean).join(", ").slice(0, 80);
}

export function createDevices({ database }) {
  const { readMany } = createReader(database);
  database.exec(`
    CREATE TABLE IF NOT EXISTS sign_ins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      agent TEXT NOT NULL,
      place TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      seen_at TEXT NOT NULL,
      ended_at TEXT,
      confirmed INTEGER NOT NULL DEFAULT 1,
      calls INTEGER NOT NULL DEFAULT 1,
      UNIQUE (user_id, session_id)
    );
    CREATE TABLE IF NOT EXISTS device_links (
      id TEXT PRIMARY KEY,
      proof TEXT NOT NULL,
      number INTEGER NOT NULL,
      choices TEXT NOT NULL,
      agent TEXT NOT NULL,
      place TEXT NOT NULL DEFAULT '',
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      secret_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_rules (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      unused_days INTEGER NOT NULL DEFAULT 180
    );
  `);

  const rowOf = database.prepare("SELECT id, seen_at AS seenAt, ended_at AS endedAt, confirmed, calls FROM sign_ins WHERE user_id = ? AND session_id = ?");
  const unusedDays = (userId) => Number(database.prepare("SELECT unused_days AS days FROM device_rules WHERE user_id = ?").get(userId)?.days ?? 180);
  let ended = () => undefined;
  const end = (id) => {
    const row = database.prepare("SELECT session_id AS sessionId, user_id AS userId FROM sign_ins WHERE id = ?").get(id);
    database.prepare("UPDATE sign_ins SET ended_at = ? WHERE id = ? AND ended_at IS NULL").run(now(), id);
    // A sign-in made by scanning has its own key, which is of no use any more.
    if (row?.sessionId.startsWith("link:")) database.prepare("DELETE FROM device_tokens WHERE id = ?").run(row.sessionId.slice(5));
    if (row) ended(row.userId, id);
  };
  const endUnused = (userId) => {
    const limit = new Date(Date.now() - unusedDays(userId) * day).toISOString();
    for (const row of database.prepare("SELECT id FROM sign_ins WHERE user_id = ? AND ended_at IS NULL AND seen_at < ?").all(userId, limit)) end(row.id);
  };

  let announce = () => undefined;
  /**
   * Notes that a sign-in is in use. Returns its row, or null once it has been signed out.
   * `signedInAt` (milliseconds) is when the person proved who they are.
   */
  function use(userId, sessionId, request, signedInAt = 0, row = rowOf.get(userId, sessionId)) {
    // `row`: the sign-in's row when the caller has read it already (null: there is none yet).
    if (row?.endedAt) return null;
    const agent = String(request.get("user-agent") ?? "").slice(0, 300);
    if (row) {
      const idle = Date.now() - Date.parse(row.seenAt);
      if (idle > unusedChoices[0] * day && idle > unusedDays(userId) * day) { end(row.id); return null; }
      if (idle > 5 * minute) database.prepare("UPDATE sign_ins SET seen_at = ?, agent = ?, place = ? WHERE id = ?").run(now(), agent, placeOf(request), row.id);
      return row;
    }
    // The same browser signing in again takes the place of what it was before.
    const before = database.prepare("SELECT id, agent, calls FROM sign_ins WHERE id = ? AND user_id = ? AND ended_at IS NULL").get(String(request.get("x-inchat-device") ?? ""), userId);
    const again = before && deviceName(before.agent) === deviceName(agent) ? before : null;
    // Sign-ins from before this list existed are noted quietly; only a fresh one is news.
    const others = Number(database.prepare("SELECT COUNT(*) AS count FROM sign_ins WHERE user_id = ? AND ended_at IS NULL").get(userId).count);
    const isNews = !again && others > 0 && Date.now() - signedInAt < 10 * minute;
    const id = secretText(9);
    const at = now();
    const made = database.prepare("INSERT OR IGNORE INTO sign_ins (id, user_id, session_id, agent, place, created_at, seen_at, confirmed, calls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, userId, sessionId, agent, placeOf(request), at, at, isNews ? 0 : 1, again?.calls ?? 1);
    if (made.changes !== 1) return rowOf.get(userId, sessionId) ?? null;
    if (again) end(again.id);
    if (isNews) announce(userId, { id, name: deviceName(agent), place: placeOf(request), at });
    return { id, seenAt: at, endedAt: null, confirmed: isNews ? 0 : 1, calls: 1 };
  }

  const isEnded = (userId, sessionId) => Boolean(rowOf.get(userId, sessionId)?.endedAt);

  // ---------- Keys of sign-ins made by scanning ----------
  const isOwnToken = (token) => typeof token === "string" && token.startsWith("ist_");
  /** The account behind one of INChat's own keys, in the shape Supabase describes a person. */
  function personOf(token) {
    const [id, secret] = token.slice(4).split(".");
    if (!id || !secret) return null;
    const row = database.prepare(`
      SELECT device_tokens.secret_hash AS secretHash, users.id AS userId, users.email FROM device_tokens
      JOIN users ON users.id = device_tokens.user_id WHERE device_tokens.id = ?
    `).get(id);
    if (!row || !sameText(row.secretHash, sha256(secret))) return null;
    return { id: row.userId, email: row.email, email_confirmed_at: now(), user_metadata: {}, factors: [], linked: true };
  }

  // ---------- Signing in by scanning ----------
  const openLink = database.prepare("SELECT id, proof, number, choices, agent, place, user_id AS userId FROM device_links WHERE id = ? AND expires_at > ?");
  const started = [];
  /** These answer before anyone is signed in: a computer asking for a picture, and asking whether it was scanned. */
  const isOpenPath = (path) => path === "/link" || /^\/link\/[\w-]{6,40}\/claim$/.test(path);

  function register({ app, emit, notify, trust, shutOut }) {
    const owner = (request, response) => {
      if (request.authenticatedLocalUserId) return request.authenticatedLocalUserId;
      response.status(401).json({ error: "Sign in to continue." });
      return "";
    };
    announce = (userId, device) => {
      emit(userId, "device:new", device);
      notify(userId, "security", {
        title: "New sign-in to your account",
        body: `${device.name}${device.place ? `, ${device.place}` : ""}. If this was not you, sign it out.`,
        tag: `device-${device.id}`, url: "/?open=devices",
      }, { urgent: true });
    };
    const listOf = (request, userId) => {
      // The rule and the sign-ins come together, and the ones unused for too long are ended from what was read.
      const [rule, signIns] = readMany([
        ["SELECT unused_days AS days FROM device_rules WHERE user_id = ?", [userId]],
        ["SELECT id, agent, place, created_at AS createdAt, seen_at AS seenAt, confirmed, calls, session_id AS sessionId FROM sign_ins WHERE user_id = ? AND ended_at IS NULL ORDER BY seen_at DESC", [userId]],
      ]);
      const days = Number(rule[0]?.days ?? 180);
      const limit = new Date(Date.now() - days * day).toISOString();
      const unused = signIns.filter((row) => row.seenAt < limit);
      for (const row of unused) end(row.id);
      return {
        unusedDays: days,
        devices: signIns.filter((row) => !unused.includes(row))
          .map(({ agent, sessionId, ...device }) => ({ ...device, name: deviceName(agent), phone: /Android|iPhone|iPad|Mobile/.test(agent), linked: sessionId.startsWith("link:"), confirmed: Boolean(device.confirmed), calls: Boolean(device.calls), current: device.id === request.deviceId })),
      };
    };
    /** Signs devices out now: their next request is refused, and open pages are told at once. */
    const endAll = (userId, ids) => {
      for (const id of ids) end(id);
      for (const id of ids) emit(userId, "device:ended", { id });
      if (ids.length) shutOut(userId, ids);
    };
    const mine = (id, userId) => Boolean(database.prepare("SELECT 1 FROM sign_ins WHERE id = ? AND user_id = ? AND ended_at IS NULL").get(id, userId));

    app.get("/api/devices", (request, response) => {
      const userId = owner(request, response);
      if (userId) response.json(listOf(request, userId));
    });
    app.delete("/api/devices/:id", (request, response) => {
      const userId = owner(request, response);
      if (!userId) return;
      const ids = request.params.id === "others"
        ? database.prepare("SELECT id FROM sign_ins WHERE user_id = ? AND ended_at IS NULL").all(userId).map((row) => row.id).filter((id) => id !== request.deviceId)
        : mine(request.params.id, userId) ? [request.params.id] : [];
      endAll(userId, ids);
      response.json(listOf(request, userId));
    });
    // The password was changed. Whoever knew the old one is signed out everywhere, at once.
    app.post("/api/devices/password", (request, response) => {
      const { userId, sessionId } = request.newPassword ?? {};
      if (!userId) return response.status(401).json({ error: "Sign in to continue." });
      const ids = database.prepare("SELECT id FROM sign_ins WHERE user_id = ? AND session_id != ? AND ended_at IS NULL").all(userId, sessionId).map((row) => row.id);
      endAll(userId, ids);
      notify(userId, "security", { title: "Your password was changed", body: "Your other devices were signed out. If this was not you, choose Forgot password now.", tag: "password", url: "/?open=devices" }, { urgent: true });
      response.json({ ended: ids.length });
    });
    app.patch("/api/devices/:id", (request, response) => {
      const userId = owner(request, response);
      if (!userId) return;
      if (!mine(request.params.id, userId)) return response.status(404).json({ error: "That device is already signed out." });
      if (request.body.confirmed === true) database.prepare("UPDATE sign_ins SET confirmed = 1 WHERE id = ?").run(request.params.id);
      if (typeof request.body.calls === "boolean") {
        database.prepare("UPDATE sign_ins SET calls = ? WHERE id = ?").run(Number(request.body.calls), request.params.id);
        emit(userId, "device:changed", { id: request.params.id, calls: request.body.calls });
      }
      response.json(listOf(request, userId));
    });
    app.put("/api/devices/unused", (request, response) => {
      const userId = owner(request, response);
      if (!userId) return;
      const days = Number(request.body.days);
      if (!unusedChoices.includes(days)) return response.status(400).json({ error: "Choose one of the times in the list." });
      database.prepare("INSERT INTO device_rules (user_id, unused_days) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET unused_days = excluded.unused_days").run(userId, days);
      response.json(listOf(request, userId));
    });

    // The computer: "show me a picture". It keeps a secret and sends only a fingerprint of it.
    app.post("/api/link", (request, response) => {
      const proof = request.body?.proof;
      if (typeof proof !== "string" || !/^[0-9a-f]{64}$/.test(proof)) return response.status(400).json({ error: "Reload the page and try again." });
      while (started.length && started[0].at < Date.now() - minute) started.shift();
      if (started.filter((item) => item.ip === request.ip).length >= linksPerMinute) return response.status(429).json({ error: "Too many tries. Wait a minute." });
      started.push({ ip: request.ip, at: Date.now() });
      database.prepare("DELETE FROM device_links WHERE expires_at <= ?").run(now());
      const choices = new Set();
      while (choices.size < 3) choices.add(randomInt(10, 100));
      const id = secretText(12);
      const number = [...choices][randomInt(0, 3)];
      const expiresAt = new Date(Date.now() + linkLife).toISOString();
      database.prepare("INSERT INTO device_links (id, proof, number, choices, agent, place, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(id, proof, number, JSON.stringify([...choices]), String(request.get("user-agent") ?? "").slice(0, 300), placeOf(request), expiresAt);
      response.status(201).json({ id, number, expiresAt });
    });
    // The computer again, every second or two: "has a phone said yes?"
    app.post("/api/link/:id/claim", (request, response) => {
      const link = openLink.get(request.params.id, now());
      if (!link) return response.status(410).json({ error: "This picture has expired." });
      if (!sameText(link.proof, sha256(String(request.body?.secret ?? "")))) return response.status(403).json({ error: "This picture belongs to another page." });
      if (!link.userId) return response.json({ waiting: true });
      database.prepare("DELETE FROM device_links WHERE id = ?").run(link.id);
      const id = secretText(9);
      const secret = secretText(32);
      database.prepare("INSERT INTO device_tokens (id, user_id, secret_hash, created_at) VALUES (?, ?, ?, ?)").run(id, link.userId, sha256(secret), now());
      const token = `ist_${id}.${secret}`;
      trust(link.userId, token); // the phone that said yes has already passed two-step sign-in
      response.json({ token });
    });
    // The phone: whose picture is this?
    app.get("/api/link/:id", (request, response) => {
      if (!owner(request, response)) return;
      const link = openLink.get(request.params.id, now());
      if (!link || link.userId) return response.status(410).json({ error: "This code has expired. Show a new one and scan again." });
      response.json({ name: deviceName(link.agent), place: link.place, choices: JSON.parse(link.choices) });
    });
    // …and yes, with the number the computer shows, so that nobody can be talked into saying yes blindly.
    app.post("/api/link/:id/approve", (request, response) => {
      const userId = owner(request, response);
      if (!userId) return;
      const link = openLink.get(request.params.id, now());
      if (!link || link.userId) return response.status(410).json({ error: "This code has expired. Show a new one and scan again." });
      if (Number(request.body.number) !== Number(link.number)) {
        database.prepare("DELETE FROM device_links WHERE id = ?").run(link.id);
        return response.status(403).json({ error: "That is not the number on the other screen. Show a new code and scan again." });
      }
      database.prepare("UPDATE device_links SET user_id = ? WHERE id = ?").run(userId, link.id);
      response.json({ approved: true });
    });
  }

  return { register, onEnd: (handler) => { ended = handler; }, use, isEnded, end, isOwnToken, personOf, isOpenPath };
}
