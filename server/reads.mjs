// Reads that do not depend on each other, asked together.
// With Postgres far from the server (Sydney to Singapore is 94 ms there and back), every statement that waits for the
// one before it costs a round trip. readMany sends the whole list as one request (server/pg.mjs); SQLite answers it
// one statement at a time, which is as fast as asking once.

/** Number of ids in one `IN (...)` list. */
export const idsPerQuery = 400;

export function createReader(database) {
  /** list: [[sql, values], ...]. Returns the rows of each statement, in order. */
  const readMany = (list) => database.readMany
    ? database.readMany(list)
    : list.map(([sql, values = []]) => database.prepare(sql).all(...values));

  /**
   * plan: { name: [[sql, values], ...], ... }. Runs every statement of every name in one request and returns
   * { name: all rows of that name's statements together }. Statements run in the order of the plan.
   */
  const readRound = (plan) => {
    const list = [];
    const names = [];
    for (const [name, statements] of Object.entries(plan)) {
      for (const statement of statements) {
        list.push(statement);
        names.push(name);
      }
    }
    const rows = Object.fromEntries(Object.keys(plan).map((name) => [name, []]));
    readMany(list).forEach((result, index) => {
      // A loop, not push(...result): a long list of rows would be too many arguments for one call.
      for (const row of result) rows[names[index]].push(row);
    });
    return rows;
  };

  /** One statement per 400 ids. `sql` holds `(?)` where the ids go. No ids, no statement. */
  const chunked = (sql, ids) => {
    const list = [];
    for (let at = 0; at < ids.length; at += idsPerQuery) {
      const part = ids.slice(at, at + idsPerQuery);
      list.push([sql.replace("(?)", `(${part.map(() => "?").join(", ")})`), part]);
    }
    return list;
  };

  return { readMany, readRound, chunked };
}
