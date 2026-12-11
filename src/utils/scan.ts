// What a scanned INChat code asks for.

function inchatUrl(text: string) {
  try {
    const url = new URL(text.trim());
    // A code made on one INChat address opens on any other: only what follows the address counts.
    return url.origin === window.location.origin || /(^|\.)barth-in-chat-app\.vercel\.app$|^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** The sign-in a computer is showing, or "". */
export const linkIdIn = (text: string) => {
  const id = inchatUrl(text)?.searchParams.get("link") ?? "";
  return /^[\w-]{6,40}$/.test(id) ? id : "";
};

/** The username in a profile code, or "". */
export const usernameIn = (text: string) => {
  const [, name = ""] = /^\/(?:profile|u)\/([^/]+)\/?$/.exec(inchatUrl(text)?.pathname ?? "") ?? [];
  try { return decodeURIComponent(name).replace(/^@/, "").toLowerCase(); } catch { return ""; }
};
