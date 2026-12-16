// Postgres behind the same synchronous interface as node:sqlite, for hosts without a disk (Vercel).
// The queries in server.mjs, features.mjs and groups.mjs stay as written for SQLite: they are translated
// here and run in a worker thread while the calling thread waits for the answer.
import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

const queryTimeoutMs = 25_000;
const tablesWithSerialId = /^\s*INSERT INTO (messages|calls|connection_requests|reports)\b/i;

/** One value written into the text of a statement, for readMany (the usual way sends the values apart from the text). */
export function literal(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("A query value is not a finite number.");
    return String(value);
  }
  if (typeof value === "bigint") return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  const text = String(value);
  // \u0001 marks the string literals while a statement is rewritten (see translateSql), so a value may not hold it.
  if (/[\u0000\u0001]/.test(text)) throw new Error("A query value holds a control character.");
  const quoted = text.replace(/'/g, "''");
  // Like pg's escapeLiteral: text with a backslash is written in the E'' form, so a backslash is never read as an escape.
  return text.includes("\\") ? ` E'${quoted.replace(/\\/g, "\\\\")}'` : `'${quoted}'`;
}

/** With `values`, they are written into the text where the ? marks are, instead of numbering the places ($1, $2). */
export function translateSql(source, values) {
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
  sql = sql.replace(/\?/g, () => (values ? literal(values[position++]) : `$${++position}`));
  if (values && position !== values.length) throw new Error(`A query has ${position} places for ${values.length} values.`);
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
  // How many statements ran and how long the thread waited for them (see stats()).
  let statements = 0;
  let waitedMs = 0;

  /** `count` is the number of statements when `text` is a batch (see readMany). */
  function call(text, values, count = 0) {
    const id = (sequence = (sequence % 1_000_000_000) + 1);
    const started = performance.now();
    statements += count || 1;
    try {
      port1.postMessage({ id, text, values, batch: count > 0 });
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
    } finally {
      waitedMs += performance.now() - started;
      // INCHAT_DB_TRACE=1 prints each call and how long it took, to find what makes a request slow.
      if (process.env.INCHAT_DB_TRACE) console.log(`[db] ${(performance.now() - started).toFixed(0)} ms ${count ? `batch of ${count}` : text.replace(/\s+/g, " ").slice(0, 90)}`);
    }
  }

  return {
    /** Statements run and milliseconds waited so far; the difference between two readings is the cost of what ran between them. */
    stats: () => ({ statements, waitedMs }),
    /**
     * Statements that do not depend on each other, sent as one request: a far-away database answers all of them
     * after one round trip instead of one each. `list` is [[sql, values], ...]; the answer is the rows of each, in order.
     * The statements run one after the other, so a write placed first is seen by the reads after it.
     */
    readMany(list) {
      const single = ([source, values = []]) => call(translateSql(source), values).rows;
      if (list.length === 0) return [];
      if (list.length === 1) return [single(list[0])];
      try {
        const text = list.map(([source, values = []]) => translateSql(source, values).replace(/[\s;]+$/, "")).join(";\n");
        const { results } = call(text, undefined, list.length);
        if (results?.length === list.length) return results.map((result) => result.rows);
      } catch (error) {
        // The database refused something: run the statements one at a time, which answers (or fails) as separate calls do.
        if (!error.code) throw error;
      }
      return list.map(single);
    },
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
