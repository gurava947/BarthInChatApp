// Pop-up messages say one short thing. A long answer from the server, or a browser's own error text, would cover the page.
const longest = 72;
const technical = /[{}<>]|\b(TypeError|ReferenceError|SyntaxError|NetworkError|AbortError|undefined|null|ECONN\w*|SQL\w*|JSON|HTTP|stack|Failed to (fetch|execute|load)|status(?: code)? \d{3})\b/;

/** The chosen language's words for the two plain sentences. i18n puts its `t` here; on its own they stay English. */
let say = (text: string) => text;
export const speakShortly = (words: (text: string) => string) => { say = words; };

/** The first sentence that says something, at most 72 characters. Browser and server jargon becomes one plain sentence. */
export function shortText(message: string): string {
  const text = message.replace(/\s+/g, " ").trim();
  // A link shown so that it can be copied by hand stays whole.
  if (/^https?:\/\/\S+$/.test(text)) return text;
  if (technical.test(text)) return say(/fetch|network|ECONN/i.test(text) ? "No connection. Try again." : "Something went wrong. Try again.");
  if (text.length <= longest) return text;
  let short = "";
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if (short && short.length + sentence.length + 1 > longest) break;
    short = short ? `${short} ${sentence}` : sentence;
  }
  if (short.length <= longest) return short;
  const cut = short.slice(0, longest - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[\s,;:.]+$/, "")}…`;
}

/** Whether a pop-up tells about something that did not work, so it is not shown with a tick. */
export const isProblem = (message: string) => /^(no |not |could not|cannot|can't|couldn't|you are offline|something went wrong|allow |choose |this browser|the .* could not)|\b(failed|unavailable|not available|could not|not deleted|not sent|too big|try again)\b/i.test(message);
