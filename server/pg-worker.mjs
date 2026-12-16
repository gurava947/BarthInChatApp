// Runs Postgres queries for server/pg.mjs, one at a time, on a single connection (so BEGIN/COMMIT work).
import { workerData } from "node:worker_threads";

const { port, signal, connectionString, schema } = workerData;
const idleReconnectMs = 60_000;
let client = null;
let inTransaction = false;
let lastUsed = 0;
let queue = Promise.resolve();

// Hosts such as Neon give "sslmode=require"; pg already checks the certificate fully for it, so say so
// explicitly (pg warns that "require" will mean less in its next major version).
function withFullTls(source) {
  try {
    const url = new URL(source);
    if (["prefer", "require", "verify-ca"].includes(url.searchParams.get("sslmode") ?? "")) url.searchParams.set("sslmode", "verify-full");
    return url.toString();
  } catch {
    return source;
  }
}

async function connect() {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, Number); // bigint: ids and COUNT(*)
  pg.types.setTypeParser(1700, Number); // numeric: SUM()
  const next = new pg.Client({ connectionString: withFullTls(connectionString), keepAlive: true, connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
  next.on("error", () => { if (client === next) client = null; });
  await next.connect();
  try {
    await next.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  } catch (error) {
    if (!["23505", "42P06"].includes(error.code)) throw error; // another instance created it first
  }
  await next.query(`SET search_path TO "${schema}"`);
  client = next;
  return next;
}

function drop() {
  const old = client;
  client = null;
  old?.end().catch(() => {});
}

/** `batch`: several statements in one text (server/pg.mjs readMany). They may be tried again after a lost connection,
    because the caller only batches statements that give the same result when they run twice. */
async function run(text, values, batch = false) {
  // A connection that sat idle may have been closed while the host was paused.
  if (client && !inTransaction && Date.now() - lastUsed > idleReconnectMs) drop();
  const isRead = /^\s*(SELECT|WITH)\b/i.test(text);
  try {
    return await (client ?? await connect()).query(text, values);
  } catch (error) {
    // SQLite finds no row for a word where a number is expected; Postgres raises. Behave like SQLite.
    if (isRead && error.code === "22P02") return { rows: [], rowCount: 0 };
    const connectionLost = !error.code || String(error.code).startsWith("08") || error.code === "57P01";
    if (!connectionLost) throw error;
    drop();
    if ((!isRead && !batch) || inTransaction) throw error;
    return (await connect()).query(text, values);
  }
}

port.on("message", ({ id, text, values, batch }) => {
  queue = queue.then(async () => {
    let reply;
    try {
      const result = await run(text, values, batch);
      if (/^\s*BEGIN\b/i.test(text)) inTransaction = true;
      // Several statements in one text come back as a list of results, one each.
      reply = batch
        ? { id, results: [].concat(result).map((one) => ({ rows: one.rows ?? [], rowCount: one.rowCount ?? 0 })) }
        : { id, rows: result.rows ?? [], rowCount: result.rowCount ?? 0 };
    } catch (error) {
      reply = { id, error: { message: error.message, code: error.code } };
    }
    if (/^\s*(COMMIT|ROLLBACK)\b/i.test(text)) inTransaction = false;
    lastUsed = Date.now();
    port.postMessage(reply);
    Atomics.store(signal, 0, id);
    Atomics.notify(signal, 0);
  });
});
