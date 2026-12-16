// Skin tones for emoji that show a person or a hand. A tone is one more character after the emoji (U+1F3FB to U+1F3FF).

/** From light to dark. The plain yellow emoji is the same emoji with no tone: "". */
export const skinTones = ["\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"] as const;
export const toneNames: Record<string, string> = {
  "": "Default skin tone",
  "\u{1F3FB}": "Light skin tone",
  "\u{1F3FC}": "Medium-light skin tone",
  "\u{1F3FD}": "Medium skin tone",
  "\u{1F3FE}": "Medium-dark skin tone",
  "\u{1F3FF}": "Dark skin tone",
};

const toneMarks = /[\u{1F3FB}-\u{1F3FF}]/gu;

/** The emoji without any tone. */
export const withoutTone = (emoji: string) => emoji.replace(toneMarks, "");

/** True when the emoji can take a tone: a hand, a person, a gesture (the Unicode property Emoji_Modifier_Base). */
export const takesTone = (emoji: string) => /^\p{Emoji_Modifier_Base}/u.test(withoutTone(emoji));

/**
 * The emoji in a tone, or plain for "". The tone goes right after the first person or hand, before any joiner:
 * a man technologist becomes man, tone, joiner, laptop. The "show as picture" mark that some hands carry is dropped,
 * because the tone makes it a picture already.
 */
export function withTone(emoji: string, tone: string) {
  const plain = withoutTone(emoji);
  if (!tone || !takesTone(plain)) return plain;
  const first = String.fromCodePoint(plain.codePointAt(0)!);
  return first + tone + plain.slice(first.length).replace(/^\uFE0F/, "");
}
