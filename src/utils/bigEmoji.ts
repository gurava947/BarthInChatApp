// A message of one to three emoji is shown big, and each of them moves the way it would.
const one = String.raw`(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})*(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})*)*)`;
const single = new RegExp(one, "gu");
const only = new RegExp(String.raw`^(?:\s*${one}){1,3}\s*$`, "u");

/** The emoji of a message that is nothing else, or null. A skin tone, a family and a flag count as one. */
export function bigEmoji(text: string): string[] | null {
  // Signs such as © are pictures to Unicode and letters to a reader.
  if (text.length > 60 || !only.test(text) || /^[\s©®™]+$/u.test(text)) return null;
  return text.match(single);
}

const moves = {
  wave: "👋🙋🤚✋🤙👐🙌🤗🫡🎋🌿🌴🌾🪁🐘",
  beat: "❤🧡💛💚💙💜🖤🤍🤎🩷🩵💖💗💓💕💞💘💝💋🥰😍😘🔥💥🫶😻",
  shake: "😂🤣😆😹😡😠🤬🥶😱🤯😨😰📞📱☎🔔⏰🛵🚗🚌🚂🚜🐝😈👿🤧🥵",
  party: "🎉🎊🥳🎂🍾🏆🎁💃🕺🎶🎵🥂🍻👯🤩🎆🎇🪔",
  float: "😢😭😔🥺😴🌙☁🎈👻🦋🕊😇💤✈🚀🛫😌🥹🛸🐟🐬🦅🌛🌜🙏😪☕🍵",
  spin: "☀🌞⭐🌟⚽🏀🏐🏏🎾🌍🌎🌏🎡🍕⚙🌀💫❄🌸🌼🌻🪩🎯",
} as const;
export type Move = keyof typeof moves | "bounce";
export const moveOf = (emoji: string): Move => {
  const [face] = emoji;
  return (Object.keys(moves) as (keyof typeof moves)[]).find((move) => [...moves[move]].includes(face)) ?? "bounce";
};

/** A tap plays it once more. An animation that has ended is only started again by taking it away for a moment. */
export function playAgain({ currentTarget }: { currentTarget: HTMLElement }) {
  const parts = [currentTarget, ...currentTarget.querySelectorAll<HTMLElement>("img")];
  for (const part of parts) part.style.animation = "none";
  void currentTarget.offsetWidth;
  for (const part of parts) part.style.animation = "";
}
