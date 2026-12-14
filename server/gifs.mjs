// GIF search for the chat's GIF tab. The GIPHY key stays on this server: pages ask here and never see it.
// With no GIPHY_KEY the route answers 404 and /api/health says gifs: false, so the page hides online GIFs.
const endpoint = "https://api.giphy.com/v1/gifs";
const pageSize = 24;
const keepMs = 10 * 60_000;
const perMinute = 30;
const away = "GIFs are not available right now. Try again in a moment.";

/** Only https files from GIPHY's own hosts are passed on. */
const fromGiphy = (value) => {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && /(^|\.)giphy\.com$/i.test(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
};

/** One GIPHY result in the shape the page uses; a result with no usable file is dropped. */
export function shapeGif(item) {
  const images = item?.images ?? {};
  const small = images.fixed_width_small ?? images.fixed_width;
  const preview = fromGiphy(small?.url);
  // "downsized" is GIPHY's own size for sending: about 2 MB at most.
  const file = fromGiphy((images.downsized ?? images.fixed_width ?? images.original)?.url);
  if (!item?.id || !preview || !file) return null;
  return {
    id: String(item.id).slice(0, 40),
    title: String(item.title ?? "").slice(0, 100),
    preview,
    still: fromGiphy((images.fixed_width_small_still ?? images.fixed_width_still)?.url) || preview,
    file,
    width: Number(small.width) || 100,
    height: Number(small.height) || 100,
  };
}

export function createGifs({ key = () => process.env.GIPHY_KEY, fetchGiphy = (...args) => fetch(...args) } = {}) {
  const enabled = () => String(key() ?? "").trim().length > 0;
  const kept = new Map();
  const asked = new Map();
  let refused = false;

  /** One page of results, from the last ten minutes when the same words were asked before. */
  async function look(words, offset) {
    const text = String(words ?? "").trim().slice(0, 50);
    const from = Math.min(500, Math.max(0, Math.floor(Number(offset)) || 0));
    const id = `${text.toLowerCase()}|${from}`;
    const old = kept.get(id);
    if (old && old.at > Date.now() - keepMs) return old.page;
    const query = new URLSearchParams({ api_key: String(key()).trim(), limit: String(pageSize), offset: String(from), rating: "pg" });
    if (text) query.set("q", text);
    let reply;
    try {
      reply = await fetchGiphy(`${endpoint}/${text ? "search" : "trending"}?${query}`, { signal: AbortSignal.timeout(7000), headers: { Accept: "application/json" } });
    } catch {
      throw Object.assign(new Error(away), { status: 502 });
    }
    if (reply.status === 429) throw Object.assign(new Error("GIF search is busy. Try again in a minute."), { status: 429 });
    if (!reply.ok) {
      // A key GIPHY turns down is the owner's to fix; say so once in the log, never the key itself.
      if ((reply.status === 401 || reply.status === 403) && !refused) { refused = true; console.warn("GIPHY did not accept GIPHY_KEY."); }
      throw Object.assign(new Error(away), { status: 502 });
    }
    const body = await reply.json().catch(() => null);
    if (!body || !Array.isArray(body.data)) throw Object.assign(new Error(away), { status: 502 });
    const total = Number(body.pagination?.total_count) || 0;
    const page = { gifs: body.data.map(shapeGif).filter(Boolean), next: from + pageSize < Math.min(total, 500) ? from + pageSize : null };
    if (kept.size > 300) kept.delete(kept.keys().next().value);
    kept.set(id, { at: Date.now(), page });
    return page;
  }

  function register({ app, authEnabled }) {
    app.get("/api/gifs", async (request, response) => {
      if (!enabled()) return response.status(404).json({ error: "GIF search is not set up." });
      const who = String(request.authenticatedLocalUserId ?? (authEnabled ? "" : request.query.userId) ?? "") || request.ip || "any";
      const recent = (asked.get(who) ?? []).filter((at) => at > Date.now() - 60_000);
      if (recent.length >= perMinute) return response.status(429).json({ error: "Too many GIF searches. Wait a minute and try again." });
      if (asked.size > 5000) asked.clear();
      asked.set(who, [...recent, Date.now()]);
      try {
        response.json(await look(request.query.q, request.query.offset));
      } catch (error) {
        response.status(error?.status ?? 502).json({ error: error?.status ? error.message : away });
      }
    });
  }

  return { enabled, look, register };
}
