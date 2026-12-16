// Colours and icons people choose for their profile and their name. A look colour is one colour ("#e0793c") or two
// joined by a comma for a gradient ("#e0793c,#d4588a"). A profile colour may carry up to four icons after a "+"
// ("#e0793c+🌙⭐"); keeping them in the same text lets them travel with the colour to everyone who sees the profile.
import type { CSSProperties } from "react";

const one = "#[0-9a-f]{6}";
const colourText = new RegExp(`^${one}(,${one})?$`, "i");

/** The profile colours: 8 flat ones, then 8 gradients. The first eight are the ones earlier versions had. */
export const profileColors = [
  "#2f8fe0", "#7a5af8", "#d4588a", "#e0793c", "#2f9c86", "#4c9a52", "#c2410c", "#334155",
  "#2f8fe0,#7a5af8", "#d4588a,#e0793c", "#2f9c86,#2f8fe0", "#4c9a52,#e8c23a", "#e0793c,#d62976", "#7a5af8,#d4588a", "#334155,#2f8fe0", "#0f766e,#84cc16",
] as const;

/** The name colours: the six of earlier versions, eight more single colours, then seven gradients. */
export const nameLooks = [
  "#e0793c", "#d4588a", "#8b6ce0", "#3a86c8", "#2f9c86", "#4c9a52",
  "#e5484d", "#d9822b", "#b5179e", "#5b6ee1", "#0f9aa9", "#6a9c1b", "#9b6b4a", "#5f7d95",
  "#e0793c,#d4588a", "#d4588a,#8b6ce0", "#8b6ce0,#3a86c8", "#3a86c8,#2f9c86", "#2f9c86,#4c9a52", "#e5484d,#d9822b", "#b5179e,#5b6ee1",
] as const;

/** One icon behind quotes of one's messages, or a pack of up to four around them. */
export const replyIcons = ["❤️", "⭐", "🔥", "🌸", "⚡", "🎵", "🍀", "🌙", "🎉", "☕"];
export const iconPacks: readonly { name: string; icons: string }[] = [
  { name: "Night sky", icons: "🌙⭐✨💫" },
  { name: "Garden", icons: "🌸🌼🍀🌿" },
  { name: "Spark", icons: "🔥⚡💥✨" },
  { name: "Music", icons: "🎵🎶🎧🎤" },
  { name: "Café", icons: "☕🍪🍰🍩" },
  { name: "Pets", icons: "🐱🐶🐾🦋" },
  { name: "Sport", icons: "🏏⚽🏀🎯" },
  { name: "Party", icons: "🎉🎈🎁🥳" },
];

type Segmenter = new (locale?: string, options?: { granularity: "grapheme" }) => { segment: (text: string) => Iterable<{ segment: string }> };
const Segments = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;
/** The separate emoji of an icon text. */
export const iconList = (text: string) => (Segments ? [...new Segments(undefined, { granularity: "grapheme" }).segment(text)].map((part) => part.segment) : [...text])
  .filter((part) => /\p{Extended_Pictographic}/u.test(part)).slice(0, 4);

export const isLookColour = (value: string) => colourText.test(value);
/** The colours of a look colour; none when the text is not one. */
export const lookStops = (value: string) => isLookColour(value) ? value.toLowerCase().split(",") : [];
/** The paint of a look colour: a colour, or a gradient. */
export const lookPaint = (value: string, angle = 135) => {
  const stops = lookStops(value);
  return stops.length > 1 ? `linear-gradient(${angle}deg, ${stops.join(", ")})` : stops[0] ?? "";
};

/** A profile colour split into its colour and the icons the profile shows over it. */
export function readCover(text = "") {
  const [colour = "", ...marks] = text.split("+");
  return { colour: isLookColour(colour) ? colour.toLowerCase() : "", icons: iconList(marks.join("")).join("") };
}
export const writeCover = (colour: string, icons = "") => colour ? `${colour}${iconList(icons).length ? `+${iconList(icons).join("")}` : ""}` : "";

/** The variables the profile's header and ring read. */
export function coverVars(text = ""): CSSProperties {
  const { colour } = readCover(text);
  const [first = "", second = first] = lookStops(colour);
  return { "--cover-a": first, "--cover-b": second, "--cover-paint": lookPaint(colour) } as CSSProperties;
}

/** The variables a name reads: its colour, and its second colour (the same when there is one only). */
export function nameVars(text = ""): CSSProperties {
  const [first = "", second = first] = lookStops(text);
  return first ? { "--name-color": first, "--name-color-2": second } as CSSProperties : {};
}
/** "true" for a name of two colours (the data-duo attribute); the style rules use it to paint the text with a gradient. */
export const nameDuo = (text = "") => lookStops(text).length > 1 ? "true" : undefined;
