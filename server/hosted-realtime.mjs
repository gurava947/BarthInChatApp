// Stands in for Socket.IO on hosts that cannot keep a socket or memory between requests (Vercel).
//   server to browser: Supabase Realtime broadcast on a topic only that account is told about
//   browser to server: POST /api/realtime/events, handled by the same code as the socket events
//   online state and ringing/active calls: rows in the database instead of memory
import { createHmac } from "node:crypto";

const onlineWindowMs = 75_000; // heartbeats come every 20 s; background tabs may stretch them to a minute
const callFields = ["id", "databaseId", "callerId", "recipientId", "kind", "status", "acceptedAt", "callerReady", "incomingNotified", "pushed", "deadlineAt", "away"];

export function createHostedRealtime({ database, supabaseUrl, supabaseKey, secret, keepAlive }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS presence (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      online_until TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS realtime_topics (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS active_calls (
      id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL
    );
  `);

  // Only accounts that have ever signed a device out have a number here; it is looked up once every few seconds.
  let numbers = { until: 0, of: new Map() };
  const version = (userId) => {
    if (numbers.until < Date.now()) numbers = { until: Date.now() + 5_000, of: new Map(database.prepare("SELECT user_id AS userId, version FROM realtime_topics").all().map((row) => [row.userId, Number(row.version)])) };
    return numbers.of.get(userId) ?? 0;
  };
  const topicOf = (userId) => {
    const number = version(userId);
    return `inchat-${createHmac("sha256", secret).update(number ? `${userId}:${number}` : userId).digest("base64url")}`;
  };
  /** After a device is signed out: the account moves to a new topic, which that device is not told about. */
  function changeTopic(userId) {
    publish(userId, "topic:changed", null);
    database.prepare("INSERT INTO realtime_topics (user_id, version) VALUES (?, 1) ON CONFLICT(user_id) DO UPDATE SET version = realtime_topics.version + 1").run(userId);
    numbers.until = 0;
  }

  // Messages raised while handling one request leave together, in order, in a single HTTP call.
  const sending = new Set();
  let batch = null;
  async function broadcast(messages) {
    const response = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: supabaseKey, "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
    });
    if (!response.ok) throw new Error(`Realtime broadcast failed with status ${response.status}.`);
  }
  function publish(userId, event, data) {
    if (!batch) {
      const messages = (batch = []);
      const delivery = Promise.resolve()
        .then(() => {
          batch = null;
          return broadcast(messages);
        })
        .catch((error) => console.error("Could not send a live update:", error));
      sending.add(delivery);
      void delivery.finally(() => sending.delete(delivery));
      keepAlive(delivery);
    }
    batch.push({ topic: topicOf(userId), event: "inchat", payload: { event, data: data ?? null }, private: false });
  }

  const now = () => new Date().toISOString();
  /** The statement that lists who is online, for readMany (server/reads.mjs). */
  const onlineQuery = () => ["SELECT user_id AS id FROM presence WHERE online_until > ?", [now()]];
  const onlineUserIds = () => database.prepare(onlineQuery()[0]).all(now()).map((row) => row.id);
  const isOnline = (userId) => Boolean(database.prepare("SELECT 1 FROM presence WHERE user_id = ? AND online_until > ?").get(userId, now()));

  const room = (name) => name.replace(/^user:/, "");
  // The parts of the Socket.IO server that server.mjs uses.
  const io = {
    use() {},
    on() {},
    to: (name) => ({ emit: (event, data) => publish(room(name), event, data) }),
    emit: (event, data) => {
      for (const userId of onlineUserIds()) publish(userId, event, data);
    },
    in: () => ({ disconnectSockets() {} }),
  };

  // Calls look like the in-memory Map of the local server; a change to a call is saved at once.
  const serialize = (call) => JSON.stringify(Object.fromEntries(callFields.map((field) => [field, call[field]])));
  const live = (json) => new Proxy({ ...JSON.parse(json), timeout: null }, {
    set(call, field, value) {
      call[field] = value;
      if (callFields.includes(field)) database.prepare("UPDATE active_calls SET state_json = ? WHERE id = ?").run(serialize(call), call.id);
      return true;
    },
  });
  const calls = {
    get(id) {
      const row = database.prepare("SELECT state_json AS json FROM active_calls WHERE id = ?").get(id);
      return row ? live(row.json) : undefined;
    },
    set(id, call) {
      database.prepare(`
        INSERT INTO active_calls (id, state_json) VALUES (?, ?)
        ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json
      `).run(id, serialize(call));
    },
    delete(id) {
      database.prepare("DELETE FROM active_calls WHERE id = ?").run(id);
    },
    values: () => database.prepare("SELECT state_json AS json FROM active_calls").all().map((row) => live(row.json)),
    entries: () => calls.values().map((call) => [call.id, call]),
  };

  function register({ app, registerSocketHandlers, onArrive, onLeave, onHeartbeat }) {
    const userOf = (request, response) => {
      if (request.authenticatedLocalUserId) return request.authenticatedLocalUserId;
      response.status(401).json({ error: "Sign in to continue." });
      return "";
    };

    // Step one for a page: learn the topic to listen on. It then reports in (below) once it is listening.
    app.get("/api/realtime/topic", (request, response) => {
      const userId = userOf(request, response);
      if (userId) response.json({ topic: topicOf(userId) });
    });

    // Every 20 seconds while a page is open. "fresh" means the page has just started listening,
    // so calls that are already ringing for this account are sent to it again.
    app.post("/api/realtime/presence", async (request, response) => {
      const userId = userOf(request, response);
      if (!userId) return;
      const cameOnline = !isOnline(userId);
      database.prepare(`
        INSERT INTO presence (user_id, online_until) VALUES (?, ?)
        ON CONFLICT(user_id) DO UPDATE SET online_until = excluded.online_until
      `).run(userId, new Date(Date.now() + onlineWindowMs).toISOString());
      database.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(now(), userId);
      onHeartbeat();
      if (cameOnline) io.emit("presence:changed");
      if (cameOnline || request.body?.fresh === true) onArrive(userId, request.body?.fresh === true);
      await Promise.all(sending);
      response.json({ topic: topicOf(userId) });
    });

    app.post("/api/realtime/offline", async (request, response) => {
      const userId = userOf(request, response);
      if (!userId) return;
      database.prepare("DELETE FROM presence WHERE user_id = ?").run(userId);
      database.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(now(), userId);
      onLeave(userId);
      io.emit("presence:changed");
      await Promise.all(sending);
      response.json({ offline: true });
    });

    app.post("/api/realtime/events", async (request, response) => {
      const userId = userOf(request, response);
      if (!userId) return;
      const { event, payload } = request.body ?? {};
      const handlers = new Map();
      registerSocketHandlers({ on: (name, handler) => handlers.set(name, handler), to: io.to }, userId);
      if (!handlers.has(event)) return response.status(400).json({ error: "Unknown live event." });
      let acknowledgement = null;
      handlers.get(event)(payload, (value) => { acknowledgement = value; });
      // Deliver before answering, so that a browser's call signals arrive in the order it sent them.
      await Promise.all(sending);
      response.json({ ack: acknowledgement });
    });
  }

  return { io, calls, isOnline, onlineQuery, onlineUserIds, register, broadcast, topicOf, changeTopic };
}
