// The colours of My QR code. A pick colours the whole page; the code itself is drawn in a darker shade of it, so every camera can read it on white.
import { contrast, fromHsl, toHsl } from "../../theme/own";

export type QrLook = { /** The page behind the card, as picked. */ page: string; /** The code's ink, from one end to the other. */ from: string; to: string };

/** The colour made darker until it reads on white. */
function ink(hex: string) {
  const [hue, saturation, lightness] = toHsl(hex);
  let shade = hex;
  for (let light = lightness; light > 4 && contrast(shade, "#ffffff") < 4.6; light -= 1) shade = fromHsl([hue, saturation, light - 1]);
  return shade;
}
const turned = (hex: string, by: number) => { const [hue, saturation, lightness] = toHsl(hex); return fromHsl([hue + by, saturation, lightness]); };
/** The same colour a little deeper, for the lower end of the page. */
export const deeper = (hex: string) => { const [hue, saturation, lightness] = toHsl(hex); return fromHsl([hue, saturation, Math.max(0, lightness - 11)]); };
/** White or dark writing, whichever reads on this page colour. */
export const onPage = (hex: string) => contrast(hex, "#ffffff") >= 3.2 ? "#ffffff" : "#14161c";

// The first six are the colours of earlier versions, so a saved choice keeps its place.
const first = [["#d62976", "#962fbf"], ["#c2410c", "#be123c"], ["#1d4ed8", "#0e7490"], ["#047857", "#3f6212"], ["#6d28d9", "#1e40af"], ["#1f2937", "#0f172a"]] as const;
const more = [
  // greys
  "#9ca3af", "#6b7280", "#374151", "#0b0f19",
  // reds and oranges
  "#ef4444", "#dc2626", "#b91c1c", "#f97316", "#ea580c", "#d97706",
  // yellows and greens
  "#eab308", "#ca8a04", "#22c55e", "#16a34a", "#15803d", "#65a30d", "#059669",
  // teals and blues
  "#14b8a6", "#0d9488", "#0891b2", "#38bdf8", "#0284c7", "#2563eb", "#1e3a8a",
  // purples and pinks
  "#8b5cf6", "#7c3aed", "#a21caf", "#ec4899", "#db2777", "#be185d",
  // pastels
  "#fbcfe8", "#bfdbfe", "#bbf7d0", "#fde68a", "#ddd6fe", "#fed7aa",
];

export const qrColors: QrLook[] = [
  ...first.map(([from, to]) => ({ page: from, from, to })),
  ...more.map((page) => ({ page, from: ink(page), to: ink(turned(page, 28)) })),
];
