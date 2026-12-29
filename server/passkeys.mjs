// A fingerprint or face in the place of the authenticator code (WebAuthn). The phone's own key store signs a question that is
// asked once; the fingerprint never leaves the phone, and the key works for this site alone. Where the phone's maker keeps
// such keys with the person's account, their new phone has them too. The code of the authenticator app stays the other way in.
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";

const askedMs = 5 * 60_000;
const most = 10;
const sha256 = (value) => createHash("sha256").update(value).digest();
const now = () => new Date().toISOString();
const same = (first, second) => first.length === second.length && timingSafeEqual(first, second);
const bytesOf = (value, longest = 4000) => typeof value === "string" && value.length <= longest && /^[A-Za-z0-9_-]+$/.test(value) ? Buffer.from(value, "base64url") : null;
/** Bits of an answer: somebody was there, and the phone checked that it was the person. */
const present = 0x01, verified = 0x04, holdsKey = 0x40;

export function createPasskeys({ database }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      site TEXT NOT NULL,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT NOT NULL DEFAULT '[]',
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS passkeys_owner_idx ON passkeys(user_id);
    CREATE TABLE IF NOT EXISTS passkey_questions (
      question TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);
  const rows = database.prepare("SELECT id, site, public_key AS publicKey, counter, transports, name, created_at AS createdAt, used_at AS usedAt FROM passkeys WHERE user_id = ? ORDER BY created_at DESC");
  const listOf = (userId) => rows.all(userId).map(({ id, name, createdAt, usedAt }) => ({ id, name, createdAt, usedAt: usedAt ?? null }));

  /** A question for this sign-in, asked once and good for five minutes. */
  function question(userId, sessionId, purpose) {
    const text = randomBytes(32).toString("base64url");
    database.prepare("DELETE FROM passkey_questions WHERE expires_at < ? OR (user_id = ? AND session_id = ? AND purpose = ?)").run(now(), userId, sessionId, purpose);
    database.prepare("INSERT INTO passkey_questions (question, user_id, session_id, purpose, expires_at) VALUES (?, ?, ?, ?, ?)").run(text, userId, sessionId, purpose, new Date(Date.now() + askedMs).toISOString());
    return text;
  }
  /** Takes the question away, whatever the answer was. True when it was asked of this sign-in, for this. */
  const taken = (text, userId, sessionId, purpose) => typeof text === "string" && Number(database.prepare("DELETE FROM passkey_questions WHERE question = ? AND user_id = ? AND session_id = ? AND purpose = ? AND expires_at >= ?")
    .run(text, userId, sessionId, purpose, now()).changes) === 1;

  /** What the browser says it answered: the right kind of answer, to our question, on our own page. Returns its bytes, or null. */
  function heard(credential, { userId, sessionId, purpose, origin }) {
    const client = bytesOf(credential?.clientData);
    let said;
    try { said = JSON.parse(client.toString("utf8")); } catch { return null; }
    const asked = taken(said?.challenge, userId, sessionId, purpose);
    return asked && said.type === `webauthn.${purpose}` && said.origin === origin && said.crossOrigin !== true ? client : null;
  }
  /** The part the phone signed: for this site, with the person there and checked. */
  function signedPart(credential, site, needs) {
    const data = bytesOf(credential?.authenticatorData);
    return data && data.length >= 37 && same(data.subarray(0, 32), sha256(site)) && (data[32] & needs) === needs ? data : null;
  }
  /** Only the two kinds of key that phones and computers make. */
  function keyFrom(der) {
    try {
      const key = createPublicKey({ key: der, format: "der", type: "spki" });
      const good = key.asymmetricKeyType === "ec" ? key.asymmetricKeyDetails.namedCurve === "prime256v1" : key.asymmetricKeyType === "rsa" && key.asymmetricKeyDetails.modulusLength >= 2048;
      return good ? key : null;
    } catch { return null; }
  }

  /** What the browser needs to make a key on this device. */
  const makeOptions = ({ userId, sessionId, site, name, label }) => ({
    challenge: question(userId, sessionId, "create"), rp: { id: site, name: "INChat" },
    user: { id: sha256(`inchat-passkey ${userId}`).toString("base64url"), name, displayName: label },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    excludeCredentials: rows.all(userId).filter((row) => row.site === site).map(({ id }) => ({ type: "public-key", id })),
    authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, attestation: "none", timeout: 60_000,
  });
  /** Keeps the key that was made. Returns what is wrong, or "". */
  function add(credential, { userId, sessionId, origin, site, name }) {
    const wrong = "The fingerprint or face could not be added. Try again.";
    if (!heard(credential, { userId, sessionId, purpose: "create", origin })) return wrong;
    const data = signedPart(credential, site, present | verified | holdsKey);
    const id = bytesOf(credential.id, 1500), der = bytesOf(credential.publicKey);
    // The name of the key stands in the signed part, after the counter and the kind of device.
    if (!data || !id || !der || !keyFrom(der) || data.length < 55 + id.length || data.readUInt16BE(53) !== id.length || !same(data.subarray(55, 55 + id.length), id)) return wrong;
    if (rows.all(userId).length >= most) return "There are ten already. Remove one first.";
    const transports = Array.isArray(credential.transports) ? credential.transports.filter((one) => ["internal", "hybrid", "usb", "nfc", "ble"].includes(one)) : [];
    const { changes } = database.prepare("INSERT OR IGNORE INTO passkeys (id, user_id, site, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(credential.id, userId, site, der.toString("base64"), data.readUInt32BE(33), JSON.stringify(transports), String(name ?? "").trim().slice(0, 60) || "Device", now());
    return Number(changes) ? "" : wrong;
  }

  /** What the browser needs to ask for a finger on a new device, or null when this person has none for this site. */
  function askOptions({ userId, sessionId, site }) {
    const mine = rows.all(userId).filter((row) => row.site === site);
    if (!mine.length) return null;
    return {
      challenge: question(userId, sessionId, "get"), rpId: site, userVerification: "required", timeout: 60_000,
      allowCredentials: mine.map(({ id, transports }) => ({ type: "public-key", id, transports: JSON.parse(transports) })),
    };
  }
  /** Whether this answer is one of the person's own keys, used here and now. */
  function check(credential, { userId, sessionId, origin, site }) {
    const client = heard(credential, { userId, sessionId, purpose: "get", origin });
    const key = typeof credential?.id === "string" ? rows.all(userId).find((row) => row.id === credential.id && row.site === site) : null;
    const data = signedPart(credential, site, present | verified);
    const signature = bytesOf(credential?.signature);
    if (!client || !key || !data || !signature) return false;
    if (!verify("sha256", Buffer.concat([data, sha256(client)]), keyFrom(Buffer.from(key.publicKey, "base64")), signature)) return false;
    // A key that counts must have gone on counting: one that lags behind is a copy. Keys that are kept with an account say 0.
    const counter = data.readUInt32BE(33);
    if ((counter || key.counter) && counter <= key.counter) return false;
    database.prepare("UPDATE passkeys SET counter = ?, used_at = ? WHERE id = ?").run(counter, now(), key.id);
    return true;
  }
  const remove = (userId, id) => Number(database.prepare("DELETE FROM passkeys WHERE id = ? AND user_id = ?").run(id, userId).changes) === 1;
  const removeAll = (userId) => { for (const table of ["passkeys", "passkey_questions"]) database.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId); };
  return { listOf, makeOptions, add, askOptions, check, remove, removeAll };
}
