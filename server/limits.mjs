// How often one account may do things that reach other people. Far above what a person does by hand, far below what a script does.
// The counts are kept in memory: on Vercel each running copy of the server counts for itself.
const minute = 60_000;
const rules = [
  { what: "comments", method: "POST", path: /^\/feed\/[^/]+\/comments$/, most: 40, per: minute },
  { what: "reactions", method: "POST", path: /^\/feed\/[^/]+\/(like|repost|save)$/, most: 120, per: minute },
  { what: "posts", method: "POST", path: /^\/(feed|updates|notes)$/, most: 60, per: 10 * minute },
  { what: "messages", method: "POST", path: /^\/(messages|messages\/[^/]+\/forward|location-shares|scheduled)$/, most: 150, per: minute },
  { what: "requests", method: "POST", path: /^\/(connection-requests|follows)$/, most: 60, per: 60 * minute },
  { what: "groups", method: "POST", path: /^\/(groups|groups\/[^/]+\/members|folder-links)$/, most: 40, per: 60 * minute },
  { what: "reports", method: "POST", path: /^\/reports$/, most: 20, per: 60 * minute },
  { what: "uploads", method: "POST", path: /^\/media$/, most: 300, per: 10 * minute },
];

/** Middleware for /api, after the sign-in check. INCHAT_LIMITS=off turns it off, for tests that fill a database. */
export function createLimits({ now = Date.now } = {}) {
  const off = process.env.INCHAT_LIMITS === "off";
  const seen = new Map();
  return (request, response, next) => {
    const rule = off ? null : rules.find((item) => item.method === request.method && item.path.test(request.path));
    if (!rule) return next();
    const who = request.authenticatedLocalUserId ?? request.ip;
    const key = `${rule.what} ${who}`;
    const at = now();
    if (seen.size > 10_000) for (const [old, entry] of seen) if (entry.until <= at) seen.delete(old);
    const entry = seen.get(key);
    if (!entry || entry.until <= at) {
      seen.set(key, { count: 1, until: at + rule.per });
      return next();
    }
    if (entry.count >= rule.most) {
      response.setHeader("Retry-After", String(Math.ceil((entry.until - at) / 1000)));
      return response.status(429).json({ error: "That was a lot at once. Wait a little and try again." });
    }
    entry.count += 1;
    next();
  };
}
