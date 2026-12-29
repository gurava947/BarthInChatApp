// How often one account may do things that reach other people. Far above what a person does by hand, far below what a script does.
// These counts are kept in memory: on Vercel each running copy of the server counts for itself.
const minute = 60_000;
const rules = [
  { what: "comments", method: "POST", path: /^\/feed\/[^/]+\/comments$/, most: 40, per: minute },
  { what: "reactions", method: "POST", path: /^\/feed\/[^/]+\/(like|repost|save)$/, most: 120, per: minute },
  { what: "posts", method: "POST", path: /^\/(feed|updates|notes)$/, most: 60, per: 10 * minute },
  { what: "messages", method: "POST", path: /^\/(messages|messages\/[^/]+\/forward|location-shares|scheduled|push\/(reply|read))$/, most: 150, per: minute },
  { what: "requests", method: "POST", path: /^\/(connection-requests|follows)$/, most: 60, per: 60 * minute },
  { what: "groups", method: "POST", path: /^\/(groups|groups\/[^/]+\/members|folder-links)$/, most: 40, per: 60 * minute },
  { what: "reports", method: "POST", path: /^\/reports$/, most: 20, per: 60 * minute },
  { what: "uploads", method: "POST", path: /^\/media$/, most: 300, per: 10 * minute },
];
// Signing in, the second step and deleting an account are worth guessing at or abusing: these are counted in the database,
// by all copies of the server together.
const shared = [
  { what: "login", method: "POST", path: /^\/login$/, most: 60, per: 10 * minute },
  { what: "two-factor", method: "POST", path: /^\/two-factor\/(setup|enable|codes|disable|verify|recovery|passkeys|passkeys\/options|passkey\/verify)$/, most: 30, per: 10 * minute },
  { what: "delete-account", method: "DELETE", path: /^\/account$/, most: 10, per: 60 * minute },
];
// New accounts from one address. A phone network puts many people behind one, so this stays generous.
const signUps = { what: "sign-up", most: 30, per: 60 * minute };

/** The visitor's address. On Vercel every request comes from the platform itself, which puts the real one in this header. */
const addressOf = (request) => (process.env.VERCEL && request.headers["x-real-ip"]) || request.ip;

/** Middleware for /api, after the sign-in check. INCHAT_LIMITS=off turns it off, for tests that fill a database. */
export function createLimits({ database, now = Date.now } = {}) {
  const off = process.env.INCHAT_LIMITS === "off";
  database.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL
    )
  `);
  // One statement, so that two copies of the server never count the same request twice or lose one.
  const countUp = database.prepare(`
    INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN rate_limits.window_start > ? THEN rate_limits.count + 1 ELSE 1 END,
      window_start = CASE WHEN rate_limits.window_start > ? THEN rate_limits.window_start ELSE excluded.window_start END
    RETURNING count, window_start AS windowStart
  `);
  const forget = database.prepare("DELETE FROM rate_limits WHERE window_start < ?");
  let forgotAt = 0;
  const seen = new Map();

  /** Milliseconds to wait, or 0 when this one may pass. */
  const inMemory = (key, rule) => {
    const at = now();
    if (seen.size > 10_000) for (const [old, entry] of seen) if (entry.until <= at) seen.delete(old);
    const entry = seen.get(key);
    if (!entry || entry.until <= at) {
      seen.set(key, { count: 1, until: at + rule.per });
      return 0;
    }
    if (entry.count >= rule.most) return entry.until - at;
    entry.count += 1;
    return 0;
  };
  const inDatabase = (key, rule) => {
    const at = now();
    if (at - forgotAt > 60 * minute) {
      forgotAt = at;
      forget.run(at - 24 * 60 * minute);
    }
    const { count, windowStart } = countUp.get(key, at, at - rule.per, at - rule.per);
    return count > rule.most ? windowStart + rule.per - at : 0;
  };
  const refuse = (response, wait) => {
    response.setHeader("Retry-After", String(Math.ceil(wait / 1000)));
    response.status(429).json({ error: "That was a lot at once. Wait a little and try again." });
    return true;
  };

  const limits = (request, response, next) => {
    if (off) return next();
    const match = (item) => item.method === request.method && item.path.test(request.path);
    const rule = rules.find(match);
    const guarded = rule ? null : shared.find(match);
    if (!rule && !guarded) return next();
    const who = request.authenticatedLocalUserId ?? request.unverifiedUserId ?? request.authenticatedSupabaseUser?.id ?? addressOf(request);
    const wait = rule ? inMemory(`${rule.what} ${who}`, rule) : inDatabase(`${guarded.what} ${who}`, guarded);
    if (wait) return refuse(response, wait);
    next();
  };
  /** Asked before a new account is made. True when there were too many from this address, and the answer has been sent. */
  limits.refusesSignUp = (request, response) => {
    if (off) return false;
    const wait = inDatabase(`${signUps.what} ${addressOf(request)}`, signUps);
    return wait ? refuse(response, wait) : false;
  };
  return limits;
}
