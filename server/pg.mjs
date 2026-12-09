// Postgres behind the same synchronous interface as node:sqlite, for hosts without a disk (Vercel).
// The queries in server.mjs, features.mjs and groups.mjs stay as written for SQLite: they are translated
// here and run in a worker thread while the calling thread waits for the answer.
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

const queryTimeoutMs = 25_000;
const tablesWithSerialId = /^\s*INSERT INTO (messages|calls|connection_requests|reports)\b/i;

export function translateSql(source) {
  const tableInfo = source.match(/^\s*PRAGMA\s+table_info\((\w+)\)\s*;?\s*$/i);
  if (tableInfo) {
    return `SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '${tableInfo[1]}'`;
  }
  // Keep string literals out of the way of the rewrites below.
  const literals = [];
  let sql = source.replace(/'(?:[^']|'')*'/g, (value) => `\u0001${literals.push(value) - 1}\u0001`);
  sql = sql
    .replace(/\bPRAGMA\s+\w+\s*=\s*\w+\s*;?/gi, "")
    .replace(/\bBEGIN IMMEDIATE\b/gi, "BEGIN")
    .replace(/\bUNIQUE COLLATE NOCASE\b/gi, "UNIQUE")
    .replace(/([\w.]+)\s*=\s*\?\s+COLLATE NOCASE\b/gi, "lower($1) = lower(?)")
    .replace(/([\w.]+)\s+COLLATE NOCASE\b/gi, "lower($1)");
  if (/\b(CREATE|ALTER) TABLE\b/i.test(sql)) {
    // "C" collation compares text byte by byte, like SQLite.
    sql = sql
      .replace(/\bINTEGER PRIMARY KEY AUTOINCREMENT\b/gi, "BIGSERIAL PRIMARY KEY")
      .replace(/\bINTEGER\b/gi, "BIGINT")
      .replace(/\bREAL\b/gi, "DOUBLE PRECISION")
      .replace(/\bTEXT\b/gi, 'TEXT COLLATE "C"');
  }
  if (/\bINSERT OR IGNORE INTO\b/i.test(sql)) {
    sql = `${sql.replace(/\bINSERT OR IGNORE INTO\b/i, "INSERT INTO").replace(/[\s;]+$/, "")} ON CONFLICT DO NOTHING`;
  }
  // Postgres folds unquoted names to lower case, so quote camelCase aliases to keep their spelling.
  sql = sql.replace(/\b[a-z][a-z0-9]*[A-Z]\w*\b/g, '"$&"');
  let position = 0;
  sql = sql.replace(/\?/g, () => `$${++position}`);
  return sql.replace(/\u0001(\d+)\u0001/g, (_match, index) => literals[Number(index)]);
}

export function createPostgresDatabase({ connectionString, schema }) {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("The database schema name may use lower case letters, digits and underscores only.");
  const { port1, port2 } = new MessageChannel();
  const signal = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL("./pg-worker.mjs", import.meta.url), {
    workerData: { port: port2, signal, connectionString, schema },
    transferList: [port2],
  });
  worker.unref();
  let sequence = 0;

  function call(text, values) {
    const id = (sequence = (sequence % 1_000_000_000) + 1);
    port1.postMessage({ id, text, values });
    const deadline = Date.now() + queryTimeoutMs;
    for (let done = Atomics.load(signal, 0); done !== id; done = Atomics.load(signal, 0)) {
      if (Atomics.wait(signal, 0, done, Math.max(0, deadline - Date.now())) === "timed-out") {
        throw new Error("The database did not answer in time.");
      }
    }
    let reply;
    do { reply = receiveMessageOnPort(port1)?.message; } while (reply && reply.id !== id);
    if (!reply) throw new Error("The database reply was lost.");
    if (reply.error) throw Object.assign(new Error(reply.error.message), { code: reply.error.code });
    return reply;
  }

  return {
    exec(source) {
      const sql = translateSql(source);
      if (sql.trim()) call(sql);
    },
    prepare(source) {
      const sql = translateSql(source);
      const insert = tablesWithSerialId.test(sql) ? `${sql.replace(/[\s;]+$/, "")} RETURNING id` : sql;
      return {
        get: (...values) => call(sql, values).rows[0],
        all: (...values) => call(sql, values).rows,
        run: (...values) => {
          const reply = call(insert, values);
          return { changes: reply.rowCount, lastInsertRowid: reply.rows[0]?.id };
        },
      };
    },
  };
}
