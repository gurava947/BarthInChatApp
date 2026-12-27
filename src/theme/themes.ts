// The one list of themes. Settings dresses the whole app in one of them; a chat can wear another.
// Every theme has a day side and a night side; the Day/Night switch picks between them.

import { bases, contrast, fromHsl, readable, sidesFrom, toHsl, type Base } from "./own.ts";

/** A theme of the list, or one's own colour: "own-", six digits, and a base look other than Day ("own-1a2b3c-dim"). */
export type ThemeId = `own-${string}` | "normal" | "inchat" | "ocean" | "forest" | "sunset" | "rose" | "lavender" | "coffee" | "midnight" | "aurora" | "waves" | "stars" | "petals";

/** One side of a theme. Everything else (hover tints, borders, focus rings) is mixed from these. */
type Side = {
  /** Page, cards and bars, then quiet controls and hairlines. */
  bg: string; card: string; field: string; line: string;
  ink: string; muted: string;
  /** Buttons and links; text placed on them; a soft tint behind them. */
  accent: string; on: string; soft: string;
  /** Send button and own bubbles. */
  grad: string;
  /** The other person's bubble. */
  theirs: string;
  /** Behind the messages. */
  wall: string;
};

export type Theme = {
  id: ThemeId;
  label: string;
  /** Small highlights, such as the unread count. */
  badge: string;
  /** Ring around unseen stories, and text posts. */
  ring: string;
  day: Side;
  night: Side;
  /** A slowly moving background. */
  live?: "aurora" | "waves" | "stars" | "petals";
};

const turn = (from: string, to: string, middle = "") => `linear-gradient(135deg, ${from}, ${middle ? `${middle}, ` : ""}${to})`;

export const themes: Theme[] = [
  {
    id: "normal", label: "Normal", badge: "#ff3040", ring: "linear-gradient(45deg, #feda75, #fa7e1e 28%, #d62976 60%, #962fbf 82%, #4f5bd5)",
    day: { bg: "#ffffff", card: "#ffffff", field: "#f0f0f2", line: "#e2e2e6", ink: "#16181d", muted: "#696d74", accent: "#d62976", on: "#ffffff", soft: "#fdeaf3", grad: turn("#d62976", "#8134af"), theirs: "#f0f0f3", wall: "#ffffff" },
    night: { bg: "#0c1014", card: "#14181d", field: "#23282e", line: "#262b30", ink: "#f5f5f5", muted: "#a2aab4", accent: "#f2619f", on: "#1d0612", soft: "#2b1724", grad: turn("#c92b70", "#7431a0"), theirs: "#23282e", wall: "#0c1014" },
  },
  {
    id: "inchat", label: "INChat", badge: "#cf5a06", ring: "conic-gradient(from 200deg, #ff9933, #f5b461 18%, #1c6be0 34%, #1557c8 58%, #138808 78%, #57b847 90%, #ff9933)",
    day: { bg: "#f7f9fd", card: "#ffffff", field: "#e9eff9", line: "#d8e1f0", ink: "#0f1f3d", muted: "#56657f", accent: "#1557c8", on: "#ffffff", soft: "#e3edfd", grad: turn("#1c6be0", "#123f9c"), theirs: "#ffffff", wall: "radial-gradient(circle at 6% 4%, rgba(255, 153, 51, .22), transparent 42%), radial-gradient(circle at 96% 98%, rgba(19, 136, 8, .18), transparent 44%), linear-gradient(160deg, #f2f6fd, #e4edfb)" },
    night: { bg: "#0a1122", card: "#111b31", field: "#1b2844", line: "#223151", ink: "#eef3ff", muted: "#97a7c6", accent: "#6aa2ff", on: "#06142e", soft: "#17284d", grad: turn("#2468d8", "#15409c"), theirs: "#1b2844", wall: "radial-gradient(circle at 6% 4%, rgba(255, 153, 51, .13), transparent 42%), radial-gradient(circle at 96% 98%, rgba(38, 150, 60, .13), transparent 44%), linear-gradient(160deg, #0d162b, #0a1122)" },
  },
  {
    id: "ocean", label: "Ocean", badge: "#e5533d", ring: turn("#5fd4d9", "#0b5f8a", "#12909f 55%"),
    day: { bg: "#f3fafb", card: "#ffffff", field: "#e2f0f3", line: "#cfe4e9", ink: "#0d2b33", muted: "#4f6d76", accent: "#0b7789", on: "#ffffff", soft: "#dcf1f5", grad: turn("#0f9aa9", "#0b5f8a"), theirs: "#ffffff", wall: "radial-gradient(ellipse at 78% 8%, rgba(255, 255, 255, .85), transparent 40%), linear-gradient(172deg, #dff3f5, #bfe3eb 58%, #a6d3e2)" },
    night: { bg: "#06161b", card: "#0c2027", field: "#163139", line: "#1b3a44", ink: "#e6f6f9", muted: "#8fb3bc", accent: "#3cc4d8", on: "#04181d", soft: "#103039", grad: turn("#0c8296", "#0b4d6b"), theirs: "#163139", wall: "radial-gradient(ellipse at 78% 6%, rgba(44, 160, 180, .25), transparent 46%), linear-gradient(172deg, #0a232b, #061419)" },
  },
  {
    id: "forest", label: "Forest", badge: "#e0622f", ring: turn("#b7d66a", "#1f6b3c", "#4fa658 55%"),
    day: { bg: "#f5f9f3", card: "#ffffff", field: "#e6f0e3", line: "#d4e2d0", ink: "#14281a", muted: "#566d5d", accent: "#2b7a3f", on: "#ffffff", soft: "#e1f1e2", grad: turn("#3b9650", "#1e6338"), theirs: "#ffffff", wall: "radial-gradient(circle at 15% 12%, rgba(255, 252, 214, .8), transparent 40%), linear-gradient(165deg, #e6f2dc, #cde5cb 55%, #b3d5b8)" },
    night: { bg: "#0a140d", card: "#112017", field: "#1b3022", line: "#233b2a", ink: "#e8f5ea", muted: "#95b09c", accent: "#66c980", on: "#06170b", soft: "#163020", grad: turn("#2c7d42", "#1a5232"), theirs: "#1b3022", wall: "radial-gradient(circle at 15% 8%, rgba(120, 170, 80, .16), transparent 44%), linear-gradient(165deg, #10231a, #0a140d)" },
  },
  {
    id: "sunset", label: "Sunset", badge: "#b51f5a", ring: turn("#ffd36b", "#c2255c", "#ff7a3d 50%"),
    day: { bg: "#fff8f3", card: "#ffffff", field: "#fcebe0", line: "#f1dacb", ink: "#3a1a12", muted: "#836052", accent: "#c9431a", on: "#ffffff", soft: "#ffe7da", grad: turn("#f26a33", "#c2255c"), theirs: "#ffffff", wall: "radial-gradient(circle at 50% 108%, rgba(255, 214, 120, .9), transparent 46%), linear-gradient(180deg, #ffe3d3, #ffcdb2 55%, #ffb59b)" },
    night: { bg: "#190d0b", card: "#251512", field: "#39211b", line: "#452921", ink: "#ffeee7", muted: "#c7a294", accent: "#ff9364", on: "#2a0d04", soft: "#3a1c13", grad: turn("#cf5327", "#93244f"), theirs: "#39211b", wall: "radial-gradient(circle at 50% 108%, rgba(226, 96, 43, .35), transparent 52%), linear-gradient(180deg, #1c0f12, #2a1512)" },
  },
  {
    id: "rose", label: "Rose", badge: "#c2185b", ring: turn("#ffc2d1", "#b3205a", "#f0507e 50%"),
    day: { bg: "#fff6f8", card: "#ffffff", field: "#fce8ee", line: "#f4d5de", ink: "#3b1220", muted: "#85586a", accent: "#c8285a", on: "#ffffff", soft: "#ffe3eb", grad: turn("#e8476f", "#b3205a"), theirs: "#ffffff", wall: "radial-gradient(circle at 88% 10%, rgba(255, 255, 255, .9), transparent 38%), linear-gradient(165deg, #ffe9ef, #ffd3de 55%, #fbbccc)" },
    night: { bg: "#1a0a10", card: "#261119", field: "#3a1b27", line: "#472231", ink: "#ffeaf0", muted: "#c79bab", accent: "#ff7fa3", on: "#33040f", soft: "#3c1524", grad: turn("#c43561", "#7e1d47"), theirs: "#3a1b27", wall: "radial-gradient(circle at 88% 6%, rgba(216, 59, 108, .22), transparent 44%), linear-gradient(165deg, #231019, #16080d)" },
  },
  {
    id: "lavender", label: "Lavender", badge: "#d6336c", ring: turn("#c9b6ff", "#4f32ab", "#8a63e6 55%"),
    day: { bg: "#f9f7ff", card: "#ffffff", field: "#eee9fb", line: "#ded6f3", ink: "#241a3d", muted: "#655a80", accent: "#6440c2", on: "#ffffff", soft: "#ebe4ff", grad: turn("#8259df", "#5133a8"), theirs: "#ffffff", wall: "radial-gradient(circle at 14% 10%, rgba(255, 255, 255, .9), transparent 40%), linear-gradient(160deg, #efe8ff, #dfd2fb 55%, #cdbdf3)" },
    night: { bg: "#110c1d", card: "#1a1429", field: "#292041", line: "#33294d", ink: "#f2ecff", muted: "#ab9fc9", accent: "#b29aff", on: "#190b3a", soft: "#281d45", grad: turn("#6a48c9", "#432a8c"), theirs: "#292041", wall: "radial-gradient(circle at 14% 8%, rgba(122, 88, 220, .24), transparent 46%), linear-gradient(160deg, #191230, #100b1b)" },
  },
  {
    id: "coffee", label: "Coffee", badge: "#b5452c", ring: turn("#e8c79a", "#6b3f1f", "#a8703f 50%"),
    day: { bg: "#fbf7f2", card: "#fffdfa", field: "#f1e8dd", line: "#e3d6c6", ink: "#2f2118", muted: "#756253", accent: "#85501f", on: "#ffffff", soft: "#f3e6d6", grad: turn("#a06a3a", "#6b3f1f"), theirs: "#fffdfa", wall: "radial-gradient(circle at 82% 14%, rgba(255, 250, 240, .9), transparent 40%), linear-gradient(168deg, #f3e7d8, #e5d2bc 58%, #d8bf9f)" },
    night: { bg: "#15100c", card: "#201914", field: "#31271f", line: "#3c3026", ink: "#f7eee5", muted: "#baa492", accent: "#dba56f", on: "#271505", soft: "#33261a", grad: turn("#8a592d", "#553318"), theirs: "#31271f", wall: "radial-gradient(circle at 82% 10%, rgba(168, 112, 63, .2), transparent 44%), linear-gradient(168deg, #1f1812, #130e0a)" },
  },
  {
    id: "midnight", label: "Midnight", badge: "#e0484f", ring: turn("#8fa7d6", "#1b2436", "#4a5f8a 55%"),
    day: { bg: "#f0f3f8", card: "#ffffff", field: "#e3e8f0", line: "#d2d9e4", ink: "#111827", muted: "#566070", accent: "#2b3f68", on: "#ffffff", soft: "#e1e8f4", grad: turn("#3d5280", "#1c2740"), theirs: "#ffffff", wall: "linear-gradient(165deg, #e6ebf4, #d3dbe9 60%, #c2cde0)" },
    night: { bg: "#000000", card: "#0b0d12", field: "#181c24", line: "#1f2530", ink: "#f3f6fb", muted: "#929daf", accent: "#8fb4ff", on: "#04122e", soft: "#131b2b", grad: turn("#2b467d", "#182646"), theirs: "#181c24", wall: "#000000" },
  },
  {
    id: "aurora", label: "Aurora", live: "aurora", badge: "#e0467c", ring: turn("#4fe0c0", "#6a4bd0", "#2fa8c9 55%"),
    day: { bg: "#f4fbfa", card: "#ffffff", field: "#e3f2f0", line: "#cfe6e2", ink: "#0f2b2d", muted: "#4f6d6f", accent: "#0b7c70", on: "#ffffff", soft: "#d9f3ee", grad: turn("#119a86", "#5b43bf"), theirs: "#ffffff", wall: "linear-gradient(165deg, #dff7f1, #dfe6fb 60%, #eadcfa)" },
    night: { bg: "#060f14", card: "#0e1a21", field: "#182933", line: "#1e333e", ink: "#e8f8f6", muted: "#91b1b4", accent: "#4fe0c0", on: "#02201a", soft: "#10302f", grad: turn("#0f8573", "#4c369f"), theirs: "#182933", wall: "linear-gradient(165deg, #071a22, #0d1430 60%, #170f2c)" },
  },
  {
    id: "waves", label: "Waves", live: "waves", badge: "#ef5a3c", ring: turn("#8fd0ff", "#1a4aa5", "#3f97f5 50%"),
    day: { bg: "#f4f9fe", card: "#ffffff", field: "#e4eff9", line: "#d0e2f3", ink: "#0f2742", muted: "#51677f", accent: "#1a62c0", on: "#ffffff", soft: "#dfecfb", grad: turn("#2f86e6", "#1a4aa5"), theirs: "#ffffff", wall: "linear-gradient(180deg, #e6f3ff, #cfe6fc 60%, #b5d7f8)" },
    night: { bg: "#07121f", card: "#0d1b2c", field: "#172a40", line: "#1d344e", ink: "#e9f3ff", muted: "#93abc5", accent: "#6cb6ff", on: "#04162b", soft: "#10263f", grad: turn("#226cc0", "#153c82"), theirs: "#172a40", wall: "linear-gradient(180deg, #0a1a2c, #081424 60%, #0b2340)" },
  },
  {
    id: "stars", label: "Stars", live: "stars", badge: "#e2498a", ring: turn("#b9bcff", "#2f3290", "#6f74ee 50%"),
    day: { bg: "#f6f6fd", card: "#ffffff", field: "#e9e9f9", line: "#d9d9f0", ink: "#1b1c3d", muted: "#5d5f80", accent: "#474bbd", on: "#ffffff", soft: "#e6e7fc", grad: turn("#5b5fe0", "#34378f"), theirs: "#ffffff", wall: "linear-gradient(170deg, #e6e7fd, #d2d4fa 55%, #c3c4f5)" },
    night: { bg: "#07081a", card: "#0f1128", field: "#1b1e3d", line: "#23264a", ink: "#f0f1ff", muted: "#9da0c8", accent: "#a5aaff", on: "#0a0c33", soft: "#1a1d45", grad: turn("#4a4ec8", "#2a2c78"), theirs: "#1b1e3d", wall: "linear-gradient(170deg, #080a22, #10123a 55%, #1a1546)" },
  },
  {
    id: "petals", label: "Petals", live: "petals", badge: "#c2185b", ring: turn("#ffd0e0", "#a83a78", "#ee7fae 50%"),
    day: { bg: "#fff8fa", card: "#ffffff", field: "#fcebf1", line: "#f3d8e2", ink: "#3d1a2a", muted: "#845b6c", accent: "#bd3f74", on: "#ffffff", soft: "#ffe6ef", grad: turn("#e0669a", "#a83a78"), theirs: "#ffffff", wall: "linear-gradient(170deg, #fff0f5, #ffdfe9 55%, #fbcfdd)" },
    night: { bg: "#190d14", card: "#24151d", field: "#37222d", line: "#442b38", ink: "#ffecf3", muted: "#c59fb0", accent: "#ff9dc2", on: "#38061c", soft: "#391a2a", grad: turn("#b84a7d", "#7c2a5a"), theirs: "#37222d", wall: "linear-gradient(170deg, #22121b, #180c13 60%, #2a1422)" },
  },
];

const byId = new Map(themes.map((theme) => [theme.id as string, theme]));
export const isOwnTheme = (id: string) => /^own-[0-9a-f]{6}(-(dim|night|pale))?$/.test(id);
/** The theme made from a colour such as "#1a2b3c", on one of the base looks (Day when none is given). */
export const ownThemeId = (colour: string, base: Base = "day") => `own-${colour.slice(1, 7)}${base === "day" ? "" : `-${base}`}` as ThemeId;
/** The colour of an own theme: "#1a2b3c". */
export const ownColour = (id: string) => `#${id.slice(4, 10)}`;
export const ownBase = (id: string): Base => bases.find((option) => option.id === id.slice(11))?.id ?? "day";
/** What the list of one's own themes keeps: the colour, and the base look after a dash when it is not Day ("#1a2b3c-dim"). */
export const ownKey = (id: string) => `#${id.slice(4)}`;
export const ownFromKey = (key: string) => `own-${key.slice(1)}` as ThemeId;

export function themeById(id: string): Theme {
  if (!byId.has(id) && isOwnTheme(id)) {
    const base = ownBase(id);
    byId.set(id, { id: id as ThemeId, label: `${ownColour(id).toUpperCase()}${base === "day" ? "" : ` · ${bases.find((option) => option.id === base)?.label}`}`, ...sidesFrom(ownColour(id), base) });
  }
  return byId.get(id) ?? themes[0];
}
export const isThemeId = (id: string): id is ThemeId => byId.has(id) || isOwnTheme(id);

// The colour themes of earlier versions, so a saved choice keeps a close match.
const renamed: Record<string, ThemeId> = { classic: "normal", leaf: "forest", frost: "ocean", violet: "lavender", teal: "ocean", plum: "lavender", amber: "sunset", neon: "aurora", sky: "waves" };
export const currentThemeId = (saved: string): ThemeId => isThemeId(saved) ? saved : renamed[saved] ?? "normal";

const against = (colour: string, grounds: string[], way: 1 | -1, enough: number) =>
  grounds.reduce((now, ground) => contrast(now, ground) >= enough ? now : fromHsl(readable(toHsl(now), ground, way, enough)), colour);

/** The same theme in high contrast: its own hues, with text, links and lines that stand out far more. */
export function strongTheme(theme: Theme): Theme {
  const strong = (side: Side, night: boolean): Side => {
    const way = night ? 1 : -1;
    const grounds = [side.bg, side.card, side.field, side.soft];
    return {
      ...side,
      ink: night ? "#ffffff" : "#000000",
      muted: against(side.muted, grounds, way, 7),
      accent: against(side.accent, grounds, way, 7),
      on: night ? "#000000" : "#ffffff",
      line: against(side.line, [side.card, side.bg], way, 3),
      // White words stand on it: every colour of the blend goes darker until they can be read well.
      grad: side.grad.replace(/#[0-9a-f]{6}/gi, (colour) => against(colour, ["#ffffff"], -1, 7)),
    };
  };
  return { ...theme, badge: against(theme.badge, ["#ffffff"], -1, 4.6), day: strong(theme.day, false), night: strong(theme.night, true) };
}

/** The colour variables every style rule reads. */
export function themeVariables(theme: Theme, night: boolean): Record<string, string> {
  const side = night ? theme.night : theme.day;
  return {
    "--app-bg": side.bg,
    "--card": side.card,
    "--sheet": side.card,
    "--field": side.field,
    "--line": side.line,
    "--ink": side.ink,
    "--muted": side.muted,
    "--accent": side.accent,
    "--on-accent": side.on,
    "--accent-soft": side.soft,
    "--grad": side.grad,
    "--on-grad": "#ffffff",
    "--ring": theme.ring,
    "--post-grad": theme.day.grad,
    "--badge": theme.badge,
    "--bubble-mine": side.grad,
    "--bubble-mine-text": "#ffffff",
    "--bubble-theirs": side.theirs,
    "--bubble-theirs-text": side.ink,
    "--wall": side.wall,
    // The names the older style rules use.
    "--green": side.accent,
    "--green-deep": side.accent,
    "--green-soft": side.soft,
    "--green-faint": `color-mix(in srgb, ${side.field} 62%, ${side.card})`,
    "--blue": side.accent,
    "--blue-text": side.accent,
    "--social-gradient": side.grad,
  };
}

let style: HTMLStyleElement | null = null;
let shown = "";

/** Dresses the whole app in a theme. Both sides are written at once, so Day/Night switches without a flash. */
export function dressApp(id: ThemeId, strong = false) {
  const key = `${id}${strong ? " strong" : ""}`;
  if (shown === key) return;
  shown = key;
  const theme = strong ? strongTheme(themeById(id)) : themeById(id);
  const rules = (night: boolean) => Object.entries(themeVariables(theme, night)).map(([name, value]) => `${name}:${value}`).join(";");
  style ??= document.head.appendChild(document.createElement("style"));
  // Repeated class names only raise the weight above the older colour rules.
  style.textContent = `html:root:root, html:root body .app-shell.app-shell.app-shell:not(.is-reels-page) {${rules(false)}}
html:root.theme-dark.theme-dark, html:root.theme-dark body .app-shell.app-shell.app-shell:not(.is-reels-page) {${rules(true)}}
html:root body .app-shell.app-shell.app-shell.is-reels-page {${rules(true)};--app-bg:#000}`;
  document.documentElement.dataset.theme = id;
}
