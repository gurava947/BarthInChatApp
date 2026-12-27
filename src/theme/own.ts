// A whole theme made from one colour, readable by day and by night whatever the colour is.

type Hsl = [hue: number, saturation: number, lightness: number];

/** "#1A2B3C", "1a2b3c" or "#abc" as "#1a2b3c"; "" when it is not a colour. */
export function cleanHex(text: string) {
  const [, hex = ""] = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim()) ?? [];
  return hex && `#${hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex}`.toLowerCase();
}

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

export function toHsl(hex: string): Hsl {
  const [red, green, blue] = channels(hex);
  const most = Math.max(red, green, blue);
  const span = most - Math.min(red, green, blue);
  const lightness = most - span / 2;
  if (!span) return [0, 0, lightness * 100];
  const hue = most === red ? ((green - blue) / span + 6) % 6 : most === green ? (blue - red) / span + 2 : (red - green) / span + 4;
  return [hue * 60, span / (1 - Math.abs(2 * lightness - 1)) * 100, lightness * 100];
}

export function fromHsl([hue, saturation, lightness]: Hsl) {
  const s = Math.min(100, Math.max(0, saturation)) / 100;
  const l = Math.min(100, Math.max(0, lightness)) / 100;
  const at = (shift: number) => {
    const turn = (shift + hue / 30 + 24) % 12;
    return Math.round((l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(turn - 3, 9 - turn, 1))) * 255).toString(16).padStart(2, "0");
  };
  return `#${at(0)}${at(8)}${at(4)}`;
}

/** Hue, saturation and brightness: the three things the colour square and its slider move. */
export function toHsv(hex: string): Hsl {
  const [hue] = toHsl(hex);
  const most = Math.max(...channels(hex));
  const least = Math.min(...channels(hex));
  return [hue, most ? (most - least) / most * 100 : 0, most * 100];
}
export function fromHsv([hue, saturation, value]: Hsl) {
  const v = value / 100;
  const l = v * (1 - saturation / 200);
  const s = l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l);
  return fromHsl([hue, s * 100, l * 100]);
}

const brightness = (hex: string) => {
  const [red, green, blue] = channels(hex).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
export const contrast = (one: string, two: string) => {
  const [dark, light] = [brightness(one), brightness(two)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
};

/** The colour made lighter or darker until it can be read on the background. */
export function readable([hue, saturation, lightness]: Hsl, background: string, way: 1 | -1, enough = 4.6): Hsl {
  let light = lightness;
  while (light > 2 && light < 98 && contrast(fromHsl([hue, saturation, light]), background) < enough) light += way;
  return [hue, saturation, light];
}

/** The four looks an own theme can be built on. Each one has a day side and a night side, so the Day and Night switch keeps working. */
export type Base = "day" | "dim" | "night" | "pale";
export const bases: readonly { id: Base; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "dim", label: "Dim" },
  { id: "night", label: "Night" },
  { id: "pale", label: "Pale" },
];

type Pair = [saturation: number, lightness: number];
type Tint = (saturation: number, lightness: number, turn?: number) => string;
type Surfaces = { bg: Pair; card: Pair | "#ffffff"; field: Pair; line: Pair; ink: Pair; muted: Pair; soft: Pair; theirs: Pair | "#ffffff"; wall: (tint: Tint) => string };
/** The wallpaper behind messages: three tints of the colour, each turned a little further round the colour wheel. */
const sweep = (from: Pair, middle: Pair, to: Pair, turns: [number, number] = [10, 24], stop = 58): Surfaces["wall"] =>
  (tint) => `linear-gradient(160deg, ${tint(...from)}, ${tint(...middle, turns[0])} ${stop}%, ${tint(...to, turns[1])})`;
/** Where each base puts the page, cards, fields, lines, text and wallpaper: saturation and lightness, mixed with the hue of the colour. */
const looks: Record<Base, { day: Surfaces; night: Surfaces }> = {
  day: {
    day: { bg: [40, 98], card: "#ffffff", field: [40, 94], line: [34, 88], ink: [40, 12], muted: [14, 39], soft: [75, 94], theirs: "#ffffff", wall: sweep([60, 95], [58, 89], [56, 83]) },
    night: { bg: [26, 5.5], card: [22, 9.5], field: [22, 15.5], line: [22, 20], ink: [40, 96], muted: [16, 69], soft: [44, 17], theirs: [22, 15.5], wall: sweep([38, 11], [34, 7.5], [38, 10], [12, 26], 60) },
  },
  dim: {
    day: { bg: [14, 91], card: [14, 96], field: [16, 86], line: [16, 79], ink: [34, 13], muted: [10, 34], soft: [60, 89], theirs: [14, 96], wall: sweep([30, 89], [28, 85], [26, 80]) },
    night: { bg: [18, 11.5], card: [18, 15.5], field: [18, 21], line: [18, 26], ink: [30, 93], muted: [12, 66], soft: [36, 21], theirs: [18, 21], wall: sweep([26, 15], [22, 12], [26, 14]) },
  },
  night: {
    day: { bg: [18, 99], card: "#ffffff", field: [22, 95], line: [20, 84], ink: [20, 5], muted: [10, 30], soft: [70, 93], theirs: "#ffffff", wall: sweep([40, 97], [38, 92], [36, 87]) },
    night: { bg: [10, 2.5], card: [14, 6], field: [14, 11], line: [14, 16], ink: [20, 98], muted: [10, 70], soft: [40, 13], theirs: [14, 11], wall: sweep([20, 5], [18, 3], [20, 4.5]) },
  },
  pale: {
    day: { bg: [62, 96], card: [70, 99], field: [58, 92], line: [48, 85], ink: [45, 14], muted: [20, 38], soft: [85, 92], theirs: [70, 99], wall: sweep([70, 94], [66, 88], [62, 82]) },
    night: { bg: [36, 8], card: [34, 12], field: [32, 18], line: [30, 23], ink: [45, 95], muted: [18, 70], soft: [52, 20], theirs: [32, 18], wall: sweep([44, 12], [40, 9], [44, 11]) },
  },
};

export function sidesFrom(hex: string, base: Base = "day") {
  const own = toHsl(hex);
  const [hue, full] = own;
  const tint = (saturation: number, lightness: number, turn = 0) => fromHsl([hue + turn, Math.min(full, saturation), lightness]);
  const paint = (value: Pair | "#ffffff") => typeof value === "string" ? value : tint(value[0], value[1]);
  const { day: by, night: at } = looks[base];
  const dayCard = paint(by.card);
  const nightCard = paint(at.card);
  const day = readable(own, dayCard, -1);
  const second = readable([hue + 26, full, Math.max(20, day[2] - 8)], dayCard, -1);
  const night = readable([hue, full, Math.max(own[2], 62)], nightCard, 1, 6);
  const grad = (one: Hsl, two: Hsl) => `linear-gradient(135deg, ${fromHsl(one)}, ${fromHsl(two)})`;
  return {
    badge: fromHsl(readable([hue + 150, Math.max(60, full), 50], dayCard, -1, 3.6)),
    ring: `linear-gradient(45deg, ${fromHsl([hue - 24, full, 68])}, ${fromHsl(day)} 55%, ${fromHsl(second)})`,
    day: { bg: paint(by.bg), card: dayCard, field: paint(by.field), line: paint(by.line), ink: paint(by.ink), muted: paint(by.muted), accent: fromHsl(day), on: "#ffffff", soft: paint(by.soft), grad: grad(day, second), theirs: paint(by.theirs), wall: by.wall(tint) },
    night: { bg: paint(at.bg), card: nightCard, field: paint(at.field), line: paint(at.line), ink: paint(at.ink), muted: paint(at.muted), accent: fromHsl(night), on: tint(60, 8), soft: paint(at.soft), grad: grad([hue, full * 0.85, day[2] * 0.92], [second[0], full * 0.85, second[2] * 0.86]), theirs: paint(at.theirs), wall: at.wall(tint) },
  };
}
