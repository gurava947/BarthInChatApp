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
function readable([hue, saturation, lightness]: Hsl, background: string, way: 1 | -1, enough = 4.6): Hsl {
  let light = lightness;
  while (light > 2 && light < 98 && contrast(fromHsl([hue, saturation, light]), background) < enough) light += way;
  return [hue, saturation, light];
}

export function sidesFrom(hex: string) {
  const own = toHsl(hex);
  const [hue, full] = own;
  const soft = Math.min(full, 46);
  const tint = (saturation: number, lightness: number, turn = 0) => fromHsl([hue + turn, Math.min(full, saturation), lightness]);
  const day = readable(own, "#ffffff", -1);
  const second = readable([hue + 26, full, Math.max(20, day[2] - 8)], "#ffffff", -1);
  const nightCard = tint(22, 9.5);
  const night = readable([hue, full, Math.max(own[2], 62)], nightCard, 1, 6);
  const grad = (one: Hsl, two: Hsl) => `linear-gradient(135deg, ${fromHsl(one)}, ${fromHsl(two)})`;
  return {
    badge: fromHsl(readable([hue + 150, Math.max(60, full), 50], "#ffffff", -1, 3.6)),
    ring: `linear-gradient(45deg, ${fromHsl([hue - 24, full, 68])}, ${fromHsl(day)} 55%, ${fromHsl(second)})`,
    day: { bg: tint(40, 98), card: "#ffffff", field: tint(40, 94), line: tint(34, 88), ink: tint(40, 12), muted: tint(14, 39), accent: fromHsl(day), on: "#ffffff", soft: tint(75, 94), grad: grad(day, second), theirs: "#ffffff", wall: `linear-gradient(160deg, ${tint(60, 95)}, ${tint(58, 89, 10)} 58%, ${tint(56, 83, 24)})` },
    night: { bg: tint(26, 5.5), card: nightCard, field: tint(22, 15.5), line: tint(22, 20), ink: tint(40, 96), muted: fromHsl([hue, Math.min(soft, 16), 69]), accent: fromHsl(night), on: tint(60, 8), soft: tint(44, 17), grad: grad([hue, full * 0.85, day[2] * 0.92], [second[0], full * 0.85, second[2] * 0.86]), theirs: tint(22, 15.5), wall: `linear-gradient(160deg, ${tint(38, 11)}, ${tint(34, 7.5, 12)} 60%, ${tint(38, 10, 26)})` },
  };
}
