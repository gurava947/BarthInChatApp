// Whether a web address can open inside INChat's own page. A site opens in a frame unless it says no, and only the
// server can read what the site says, because a browser hides those headers from a page of another address.
// The server fetches addresses for people, so every address is checked before it is used: web addresses only,
// the ports of the web, no sign-in details, and nothing that points back into the network the server runs in.
// The check runs on the address the connection really uses (not the name that was typed), again after every redirect.
import { lookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

const hops = 4;
const waitMs = 5000;

/** Addresses that are not on the public internet: this machine, private networks, link-local, documentation, multicast, reserved. */
const closed = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) closed.addSubnet(network, bits, "ipv4");
for (const [network, bits] of [
  ["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) closed.addSubnet(network, bits, "ipv6");

/** Whether an address (not a name) is on the public internet. An IPv4 address written in the IPv6 way is never taken for one. */
export function isPublicAddress(address) {
  const kind = isIP(address);
  if (!kind || (kind === 6 && /^(0{0,4}:){2,5}ffff:/i.test(address))) return false;
  return !closed.check(address, kind === 6 ? "ipv6" : "ipv4");
}

/** The address a connection will use is looked up here, so a name that points inside is refused even when it changes between two lookups. */
const lookUpPublic = (allowPrivate) => (name, options, done) => {
  lookup(name, { ...options, all: true, verbatim: true }, (error, found) => {
    if (error) return done(error);
    const open = found.filter(({ address }) => allowPrivate || isPublicAddress(address));
    if (!open.length) return done(Object.assign(new Error("That address is not on the public internet."), { code: "EBLOCKED" }));
    if (options.all) return done(null, open);
    done(null, open[0].address, open[0].family);
  });
};

/** "https://example.com/page" as a URL, or null when it is not an address this server may fetch. */
export function webAddress(text, { allowPrivate = false } = {}) {
  let url;
  try { url = new URL(String(text).trim()); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || !url.hostname) return null;
  if (!allowPrivate && url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !allowPrivate && !isPublicAddress(host)) return null;
  if (!allowPrivate && (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))) return null;
  return url;
}

/** What the headers of a page say about being shown inside the page of another address. */
export function framing(headers, origin = "") {
  const text = (name) => String(headers[name] ?? "").toLowerCase();
  const options = text("x-frame-options").split(",").map((part) => part.trim());
  if (options.some((part) => part === "deny" || part === "sameorigin" || part.startsWith("allow-from"))) return "frame-options";
  for (const policy of text("content-security-policy").split(/,(?=\s*[a-z-]+\s)/)) {
    const ancestors = policy.split(";").map((part) => part.trim().split(/\s+/)).find(([name]) => name === "frame-ancestors");
    if (!ancestors) continue;
    const sources = ancestors.slice(1);
    if (!sources.length || sources.includes("'none'")) return "csp";
    if (!sources.some((source) => source === "*" || source === origin.toLowerCase() || (origin.startsWith("https:") && source === "https:") || (origin.startsWith("http:") && source === "http:"))) return "csp";
  }
  if (/^\s*attachment/i.test(String(headers["content-disposition"] ?? ""))) return "download";
  return "";
}

function ask(url, allowPrivate) {
  return new Promise((resolve, reject) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const call = send(url, {
      method: "GET",
      agent: false,
      lookup: lookUpPublic(allowPrivate),
      headers: { "user-agent": "INChat-LinkCheck/1.0", accept: "text/html,application/xhtml+xml,*/*;q=0.5", range: "bytes=0-0", connection: "close" },
      timeout: waitMs,
    }, (response) => {
      response.destroy();
      resolve({ status: response.statusCode ?? 0, headers: response.headers });
    });
    call.on("timeout", () => call.destroy(Object.assign(new Error("The site did not answer."), { code: "ETIMEDOUT" })));
    call.on("error", reject);
    call.end();
  });
}

/** { embeddable, url, reason }: whether the address can open in a frame, the address it ends at, and why not. Never throws. */
export async function checkLink(text, { origin = "", allowPrivate = false } = {}) {
  let url = webAddress(text, { allowPrivate });
  if (!url) return { embeddable: false, url: "", reason: "not-web" };
  try {
    for (let hop = 0; hop <= hops; hop += 1) {
      const { status, headers } = await ask(url, allowPrivate);
      if (status >= 300 && status < 400 && headers.location) {
        const next = webAddress(new URL(headers.location, url).href, { allowPrivate });
        if (!next) return { embeddable: false, url: url.href, reason: "blocked" };
        url = next;
        continue;
      }
      if (status >= 400 && status !== 416) return { embeddable: false, url: url.href, reason: "unreachable" };
      const reason = framing(headers, origin);
      return { embeddable: !reason, url: url.href, ...(reason && { reason }) };
    }
    return { embeddable: false, url: url.href, reason: "unreachable" };
  } catch (cause) {
    return { embeddable: false, url: url.href, reason: cause?.code === "EBLOCKED" ? "blocked" : "unreachable" };
  }
}

/** GET /api/link-check?url=...&origin=...: asked by someone signed in, a few times a minute. */
export function createLinkCheck({ allowPrivate = process.env.INCHAT_LINK_CHECK_ALLOW_PRIVATE === "1" } = {}) {
  const asked = new Map();
  function register({ app, authEnabled }) {
    app.get("/api/link-check", async (request, response) => {
      const who = String(request.authenticatedLocalUserId ?? (authEnabled ? "" : request.query.userId) ?? "") || request.ip || "any";
      const recent = (asked.get(who) ?? []).filter((at) => at > Date.now() - 60_000);
      if (recent.length >= 30) return response.status(429).json({ error: "Too many links. Try again in a minute." });
      if (asked.size > 5000) asked.clear();
      asked.set(who, [...recent, Date.now()]);
      const origin = String(request.query.origin ?? "");
      response.json(await checkLink(String(request.query.url ?? ""), { origin: /^https?:\/\/[^/\s]+$/i.test(origin) ? origin : "", allowPrivate }));
    });
  }
  return { register, check: (text, options) => checkLink(text, { allowPrivate, ...options }) };
}
