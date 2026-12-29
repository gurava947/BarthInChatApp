// Web Push: messages, calls and reminders reach a phone or computer even while INChat is closed.
// The text is encrypted for one browser (RFC 8291) and this server signs each request (VAPID, RFC 8292).
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";

// Browsers hand out the address to send to, so only the real push services are ever contacted.
const pushHosts = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const site = "https://barth-in-chat-app.vercel.app";

export function validEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    if (process.env.INCHAT_PUSH_TEST_ORIGIN && url.origin === process.env.INCHAT_PUSH_TEST_ORIGIN) return true;
    return url.protocol === "https:" && !url.username && !url.port && pushHosts.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

export function encryptPayload(text, keys) {
  const browserKey = Buffer.from(keys.p256dh, "base64url");
  const ecdh = createECDH("prime256v1");
  const serverKey = ecdh.generateKeys();
  const shared = ecdh.computeSecret(browserKey);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, serverKey]);
  const secret = Buffer.from(hkdfSync("sha256", shared, Buffer.from(keys.auth, "base64url"), info, 32));
  const salt = randomBytes(16);
  const key = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", secret, salt, "Content-Encoding: nonce\0", 12));
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(21);
  salt.copy(head);
  head.writeUInt32BE(4096, 16);
  head[20] = serverKey.length;
  return Buffer.concat([head, serverKey, body]);
}

export function createPush({ database, keepAlive }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS app_keys (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      keys_json TEXT NOT NULL,
      time_zone TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);
  `);
  // Which signed-in device a subscription belongs to, so a device that does not ring for calls gets no call alerts.
  const columns = new Set(database.prepare("PRAGMA table_info(push_subscriptions)").all().map((column) => column.name));
  if (!columns.has("device_id")) database.exec("ALTER TABLE push_subscriptions ADD COLUMN device_id TEXT");

  let keys = null;
  /** The pair that identifies this server to the push services; made once and kept in the database. */
  function vapidKeys() {
    if (keys) return keys;
    const read = database.prepare("SELECT value FROM app_keys WHERE name = ?");
    if (!read.get("vapid")) {
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      database.prepare("INSERT OR IGNORE INTO app_keys (name, value) VALUES (?, ?)").run("vapid", JSON.stringify(privateKey.export({ format: "jwk" })));
    }
    const jwk = JSON.parse(read.get("vapid").value);
    keys = {
      secret: createPrivateKey({ key: jwk, format: "jwk" }),
      publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url"),
    };
    return keys;
  }

  function authorization(endpoint) {
    const { secret, publicKey } = vapidKeys();
    const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site };
    const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
    const signature = sign("sha256", Buffer.from(unsigned), { key: secret, dsaEncoding: "ieee-p1363" }).toString("base64url");
    return `vapid t=${unsigned}.${signature}, k=${publicKey}`;
  }

  const remove = (endpoint) => database.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);

  async function deliver(subscription, payload, { ttl, urgent }) {
    const response = await fetch(subscription.endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: authorization(subscription.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(ttl),
        Urgency: urgent ? "high" : "normal",
      },
      body: encryptPayload(JSON.stringify(payload), JSON.parse(subscription.keysJson)),
    });
    // The browser was uninstalled or took the permission back.
    if (response.status === 404 || response.status === 410) remove(subscription.endpoint);
    else if (!response.ok) console.warn(`A push service answered ${response.status}.`);
  }

  /** Sends to every device of one account. It never delays or breaks the request that caused it. A payload that differs from device to device is a function of the device. */
  function send(userId, payload, { ttl = 86_400, urgent = false, allow = () => true } = {}) {
    let targets;
    try {
      targets = database.prepare("SELECT endpoint, keys_json AS keysJson, time_zone AS timeZone, device_id AS deviceId FROM push_subscriptions WHERE user_id = ?").all(userId).filter((target) => allow(target));
    } catch (error) {
      console.error("Could not look up notification devices:", error);
      return;
    }
    if (!targets.length) return;
    keepAlive(Promise.all(targets.map((target) => deliver(target, typeof payload === "function" ? payload(target) : payload, { ttl, urgent })
      .catch((error) => console.warn("Could not send a notification:", error.message)))));
  }

  function subscribe(userId, subscription, timeZone, deviceId = null) {
    const { endpoint, keys: browserKeys } = subscription ?? {};
    const keyBytes = (value) => typeof value === "string" ? Buffer.from(value, "base64url").length : 0;
    if (typeof endpoint !== "string" || endpoint.length > 1000 || !validEndpoint(endpoint)
      || keyBytes(browserKeys?.p256dh) !== 65 || keyBytes(browserKeys?.auth) !== 16) return false;
    database.prepare(`
      INSERT INTO push_subscriptions (endpoint, user_id, keys_json, time_zone, created_at, device_id) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, keys_json = excluded.keys_json, time_zone = excluded.time_zone, device_id = excluded.device_id
    `).run(endpoint, userId, JSON.stringify({ p256dh: browserKeys.p256dh, auth: browserKeys.auth }), timeZone, new Date().toISOString(), typeof deviceId === "string" ? deviceId.slice(0, 80) : null);
    return true;
  }

  const unsubscribe = (userId, endpoint) => database.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").run(String(endpoint), userId);

  return { publicKey: () => vapidKeys().publicKey, signingKey: () => vapidKeys().secret, send, subscribe, unsubscribe };
}
