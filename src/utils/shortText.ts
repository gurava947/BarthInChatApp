// Pop-up messages say one short thing. A long answer from the server, or a browser's own error text, would cover the page.
const longest = 72;
const technical = /[{}<>]|\b(TypeError|ReferenceError|SyntaxError|NetworkError|AbortError|undefined|null|ECONN\w*|SQL\w*|JSON|HTTP|stack|Failed to (fetch|execute|load)|status(?: code)? \d{3}|[Ss]upabase|Realtime|[Ww]eb ?[Ss]ocket|JWT|(?:access|refresh) token|schema|migration|Internal Server Error|Bad Gateway)\b/;

/** The chosen language's words for the two plain sentences. i18n puts its `t` here; on its own they stay English. */
let say = (text: string) => text;
export const speakShortly = (words: (text: string) => string) => { say = words; };

/** How long a line reads. Telugu vowel signs and joiners sit on the letter before them, so they take no room. */
const wide = (line: string) => /[\u0C00-\u0C7F]/.test(line) ? line.replace(/[\u0C00-\u0C04\u0C3C\u0C3E-\u0C56\u0C62\u0C63\u200C\u200D]/g, "").length : line.length;

/** The first sentence that says something, at most 72 characters. Browser and server jargon becomes one plain sentence. */
export function shortText(message: string): string {
  const text = message.replace(/\s+/g, " ").trim();
  // A link shown so that it can be copied by hand stays whole.
  if (/^https?:\/\/\S+$/.test(text)) return text;
  if (technical.test(text)) return say(/fetch|network|ECONN/i.test(text) ? "No connection. Try again." : "Something went wrong. Try again.");
  if (wide(text) <= longest) return text;
  let short = "";
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if (short && wide(short) + wide(sentence) + 1 > longest) break;
    short = short ? `${short} ${sentence}` : sentence;
  }
  if (wide(short) <= longest) return short;
  const cut = short.slice(0, longest - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[\s,;:.]+$/, "")}…`;
}

/** Whether a pop-up tells about something that did not work, so it is not shown with a tick. */
export const isProblem = (message: string) => /^(no |not |could not|cannot|can't|couldn't|you are offline|something went wrong|allow |choose |this browser|the .* could not)|\b(failed|unavailable|not available|could not|not deleted|not sent|too big|try again)\b/i.test(message);
