// Everything that can hang behind the messages of a chat. Scenes and patterns are drawn here, so they
// cost no download; patterns take the colour of the theme.
import { themeById, themeVariables } from "../theme/themes";
import { chatWallpaperThemes, wallpaperThemeGroups } from "./chatThemes";
import type { ChatWallpaperTheme } from "../types";

const svg = (body: string, attributes: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`)}")`;
const drawn = (size: number, body: string) => svg(body, `width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"`);

export const patterns: { id: ChatWallpaperTheme; label: string; mask: string; size: number }[] = [
  { id: "pattern-doodle", label: "Doodle", size: 160, mask: drawn(160, `<circle cx="24" cy="26" r="9"/><path d="M60 18h22a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H70l-8 6v-6a6 6 0 0 1-6-6v-8a6 6 0 0 1 4-6"/><path d="M126 20l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z"/><path d="M22 84c-8-10 6-18 10-7 4-11 18-3 10 7l-10 10z"/><path d="M78 74v22m0-22l16-5v22"/><circle cx="73" cy="97" r="5"/><circle cx="89" cy="92" r="5"/><path d="M120 82h26v18h-26zm6-6h14v6"/><circle cx="133" cy="91" r="5"/><path d="M16 134q8-10 16 0t16 0"/><path d="M82 124l24 12-24 12 5-12z"/><path d="M130 126a12 12 0 1 0 14 17 10 10 0 0 1-14-17"/>`) },
  { id: "pattern-dots", label: "Dots", size: 22, mask: svg(`<circle cx="11" cy="11" r="1.7"/>`, `width="22" height="22" viewBox="0 0 22 22"`) },
  { id: "pattern-waves", label: "Waves", size: 80, mask: drawn(80, `<path d="M0 10q10-9 20 0t20 0 20 0 20 0M0 30q10-9 20 0t20 0 20 0 20 0M0 50q10-9 20 0t20 0 20 0 20 0M0 70q10-9 20 0t20 0 20 0 20 0"/>`) },
  { id: "pattern-stars", label: "Stars", size: 120, mask: drawn(120, `<path d="M28 16l4 10 11 1-8 7 2 11-9-6-9 6 2-11-8-7 11-1z"/><path d="M90 62l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"/><path d="M82 20v10m-5-5h10M30 84v8m-4-4h8"/><circle cx="62" cy="104" r="2"/><circle cx="108" cy="110" r="3"/><circle cx="56" cy="54" r="3"/>`) },
  { id: "pattern-hearts", label: "Hearts", size: 110, mask: drawn(110, `<path d="M30 46C12 32 20 16 30 26c10-10 18 6 0 20z"/><path d="M82 96C66 84 73 70 82 78c9-8 16 6 0 18z"/><path d="M84 30c-7-6-4-12 0-8 4-4 7 2 0 8zM28 92c-7-6-4-12 0-8 4-4 7 2 0 8z"/>`) },
  { id: "pattern-leaves", label: "Leaves", size: 130, mask: drawn(130, `<path d="M20 60C20 30 40 18 62 18c0 26-14 42-42 42zm0 0l26-26"/><path d="M110 112c-24 2-36-12-38-32 22-2 38 10 38 32zm0 0L84 92"/><path d="M96 46c-8-8-6-18 4-24 8 8 6 18-4 24zm0 0l3-14M28 112c8-8 6-18-4-24-8 8-6 18 4 24zm0 0l-3-14"/>`) },
  { id: "pattern-kolam", label: "Kolam", size: 96, mask: drawn(96, `<path d="M48 8c16 14 16 26 0 40-16-14-16-26 0-40zM48 48c16 14 16 26 0 40-16-14-16-26 0-40zM8 48c14-16 26-16 40 0-14 16-26 16-40 0zM48 48c14-16 26-16 40 0-14 16-26 16-40 0z"/><circle cx="48" cy="48" r="4"/><circle cx="0" cy="0" r="10"/><circle cx="96" cy="0" r="10"/><circle cx="0" cy="96" r="10"/><circle cx="96" cy="96" r="10"/>`) },
  { id: "pattern-tiles", label: "Tiles", size: 56, mask: drawn(56, `<path d="M28 2l26 26-26 26L2 28zM28 16l12 12-12 12-12-12z"/>`) },
];

const picture = (colours: [string, string, string], body: string) => svg(`<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${colours[0]}"/><stop offset=".55" stop-color="${colours[1]}"/><stop offset="1" stop-color="${colours[2]}"/></linearGradient></defs><rect width="600" height="900" fill="url(#s)"/>${body}`, `viewBox="0 0 600 900" preserveAspectRatio="xMidYMax slice"`);
const sky = Array.from({ length: 46 }, (_, star) => `<circle cx="${(star * 137) % 600}" cy="${(star * 83) % 520}" r="${0.8 + star % 3 * 0.6}" opacity="${0.35 + star % 4 * 0.15}"/>`).join("");
const pines = (y: number, size: number, step: number, colour: string) => `<g fill="${colour}">${Array.from({ length: Math.ceil(640 / step) }, (_, tree) => { const x = tree * step - 10; const high = size * (0.75 + (tree * 7 % 5) / 10); return `<path d="M${x} ${y}l${size * 0.3} ${-high} ${size * 0.3} ${high}z"/>`; }).join("")}<rect y="${y - 2}" width="600" height="900"/></g>`;
const city = Array.from({ length: 13 }, (_, house) => { const x = house * 48 - 8; const top = 560 + (house * 61 % 170); const windows = Array.from({ length: 24 }, (_w, at) => (at * 5 + house * 3) % 7 < 3 ? `<rect x="${x + 7 + at % 3 * 12}" y="${top + 14 + Math.floor(at / 3) * 26}" width="6" height="10" fill="#ffd98a" opacity=".75"/>` : "").join(""); return `<rect x="${x}" y="${top}" width="44" height="400" fill="${house % 2 ? "#141a38" : "#1b2247"}"/>${windows}`; }).join("");

export const scenes: { id: ChatWallpaperTheme; label: string; background: string }[] = [
  { id: "scene-1", label: "Dawn hills", background: picture(["#8fb7ee", "#f6c9c0", "#ffe3b8"], `<circle cx="410" cy="430" r="62" fill="#fff3d2"/><path d="M0 560Q120 440 260 540T600 470V900H0z" fill="#c69bb6"/><path d="M0 650Q160 540 330 640T600 590V900H0z" fill="#8f7ba8"/><path d="M0 750Q190 660 360 730T600 700V900H0z" fill="#5c5c8c"/><path d="M0 830Q200 770 400 820T600 800V900H0z" fill="#3b4470"/>`) },
  { id: "scene-2", label: "Moonlit sea", background: picture(["#071029", "#173063", "#2c5d92"], `<g fill="#fff">${sky}</g><circle cx="420" cy="190" r="52" fill="#f4f1dc"/><circle cx="402" cy="178" r="46" fill="#132a58" opacity=".28"/><path d="M0 560h600v340H0z" fill="#0d2549"/><path d="M380 566h80l-10 8h-60zM370 596h100l-14 8h-72zM350 636h140l-20 9H372zM330 690h180l-26 10H356zM300 760h240l-36 12H338z" fill="#f4f1dc" opacity=".35"/><path d="M0 640q75-24 150 0t150 0 150 0 150 0v260H0z" fill="#0a1d3b" opacity=".7"/><path d="M0 760q75-28 150 0t150 0 150 0 150 0v140H0z" fill="#07152c"/>`) },
  { id: "scene-3", label: "Dunes", background: picture(["#ffd9a0", "#ffb27d", "#f08c6b"], `<circle cx="180" cy="330" r="80" fill="#fff1cf" opacity=".9"/><path d="M0 560Q170 450 330 540T600 500V900H0z" fill="#e39a62"/><path d="M0 560Q170 450 330 540 220 600 0 700z" fill="#f2b57c"/><path d="M0 700Q200 590 400 680T600 640V900H0z" fill="#c9744f"/><path d="M0 700Q200 590 400 680 260 730 0 820z" fill="#dd8a5d"/><path d="M0 830Q240 740 600 820V900H0z" fill="#a2533f"/>`) },
  { id: "scene-4", label: "Misty pines", background: picture(["#dfeee9", "#b9d7cf", "#8ab5aa"], `${pines(560, 120, 44, "#a5c8be")}${pines(660, 170, 62, "#6f9f94")}${pines(780, 230, 84, "#3f736b")}${pines(890, 260, 108, "#1f4d48")}`) },
  { id: "scene-5", label: "City lights", background: picture(["#1a1440", "#50307a", "#c15a86"], `<g fill="#fff">${sky}</g>${city}`) },
  { id: "scene-6", label: "Cloud sky", background: picture(["#4f9be8", "#a6d4fb", "#eaf6ff"], `<g fill="#fff"><g opacity=".92"><ellipse cx="150" cy="230" rx="120" ry="38"/><circle cx="120" cy="205" r="50"/><circle cx="190" cy="195" r="62"/></g><g opacity=".8"><ellipse cx="460" cy="430" rx="140" ry="42"/><circle cx="420" cy="400" r="56"/><circle cx="500" cy="390" r="70"/></g><g opacity=".7"><ellipse cx="180" cy="660" rx="150" ry="44"/><circle cx="130" cy="628" r="58"/><circle cx="215" cy="616" r="74"/></g></g>`) },
];

const brightness = (hex: string) => {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  return 0.299 * red + 0.587 * green + 0.114 * blue;
};

export const gradients = wallpaperThemeGroups.flatMap((group) => group.options).filter((option) => option.id !== "none");
const pictures = new Map<string, string>(scenes.map(({ id, background }) => [id, background]));

/** A wallpaper made in the studio: an optional pattern, the angle of the colours, and one to four colours. */
export type Mix = { pattern: string; angle: number; colours: string[] };
export const mixPatterns = patterns.map((pattern) => pattern.id.replace("pattern-", ""));
export const mixId = ({ pattern, angle, colours }: Mix): ChatWallpaperTheme =>
  `mix-${pattern}-${Math.round(((angle % 360) + 360) % 360)}-${colours.slice(0, 4).map((colour) => colour.replace("#", "").toLowerCase()).join("-")}`;
export function readMix(id: string): Mix | null {
  const found = /^mix-([a-z]+)-(\d{1,3})((?:-[0-9a-f]{6}){1,4})$/.exec(id);
  if (!found || (found[1] !== "plain" && !mixPatterns.includes(found[1]))) return null;
  return { pattern: found[1], angle: Number(found[2]) % 360, colours: found[3].slice(1).split("-").map((hex) => `#${hex}`) };
}

export type Wall = { paint?: string; mask?: string; size?: number; photo?: boolean; live?: string; flow: boolean; /** The colour a pattern is drawn in, where the paint is not the theme's. */ tone?: string };

/** What to draw for a wallpaper's name. "none" and "plain" leave the theme's own background. */
export function wallOf(id: string, viewerId: string, night: boolean, themeWall: string, themeLive?: string): Wall {
  const flows = (background: string) => background.includes("gradient");
  if (id.startsWith("photo-")) return { paint: `url("/api/media/${encodeURIComponent(id.slice(6))}?userId=${encodeURIComponent(viewerId)}")`, photo: true, flow: false };
  if (id.startsWith("hex-")) return { paint: `#${id.slice(4)}`, flow: false };
  const mix = readMix(id);
  if (mix) {
    const pattern = patterns.find((option) => option.id === `pattern-${mix.pattern}`);
    // Dark paint gets a light pattern, light paint a dark one.
    const tone = mix.colours.reduce((sum, colour) => sum + brightness(colour), 0) / mix.colours.length < 0.4 ? "#ffffff" : "#000000";
    return { paint: mix.colours.length > 1 ? `linear-gradient(${mix.angle}deg, ${mix.colours.join(", ")})` : mix.colours[0], mask: pattern?.mask, size: pattern?.size, tone, flow: false };
  }
  if (id.startsWith("app-")) {
    const theme = themeById(id.slice(4));
    const paint = themeVariables(theme, night)["--wall"];
    return { paint, live: theme.live, flow: flows(paint) };
  }
  if (pictures.has(id)) return { paint: pictures.get(id), photo: true, flow: false };
  const gradient = id === "none" ? undefined : chatWallpaperThemes.find((option) => option.id === id);
  if (gradient) return { paint: gradient.background, flow: true };
  const pattern = patterns.find((option) => option.id === id);
  return { mask: pattern?.mask, size: pattern?.size, live: pattern ? undefined : themeLive, flow: flows(themeWall) };
}
