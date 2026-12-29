// The server and sealed chats tell of a message without text in a few English words ("📷 Photo", "Sticker"). They are
// stored and sent like that, so they are said in the app's language where they are shown. This file imports nothing, so
// the tests can load it.
type Say = (text: string, values?: Record<string, string>) => string;

/** Words that stand for a message, with or without an icon before them. */
export const kindNames = ["View once photo", "File", "Sent a file", "Sticker", "Round video", "Video message", "Voice message", "Photo", "Video",
  "Contact", "Live location", "Location", "Post", "Shared a post", "Shared a post or reel", "Poll", "Event", "Attachment", "Deleted message",
  "Start a conversation", "Message"];
const names = new Set(kindNames);

/** Such a line in the words of `say`. A person's own words in it, like a caption or a poll question, stay as written. */
export function kindWords(line: string, say: Say) {
  const named = /^(Poll|Event|Contact): ([^]*)$/.exec(line);
  if (named) return say(named[1] === "Poll" ? "Poll: {question}" : named[1] === "Event" ? "Event: {title}" : "Contact: {name}", { question: named[2], title: named[2], name: named[2] });
  const [, icon = "", words, rest = ""] = /^(📷 |🎥 |🎤 |📹 |📊 |📅 |👤 |📍 )?([^]*?)( · [^]*)?$/u.exec(line)!;
  const many = /^(\d+) (photos|videos)$/.exec(words);
  if (many) return icon + say(many[2] === "photos" ? "{count} photos" : "{count} videos", { count: many[1] }) + rest;
  return names.has(words) ? icon + say(words) + rest : line;
}

/** For a line whose message is not at hand: only the forms a person is unlikely to type count as ours. */
export const looksLikeKindWords = (line: string) => /^(📷|🎥|🎤|📹|📊|📅|👤|📍) |^(Attachment|Deleted message|Sent a file|Shared a post|Shared a post or reel|Start a conversation|View once photo)$/u.test(line);

/** Sealed chats name the reader "You", and a sender they do not know "Someone". */
export const personName = (name: string, say: Say) => name === "You" || name === "Someone" ? say(name) : name;
