// One of the chat wallpapers for the install page (src/get/main.ts), another one each time.
export type WallChoice = { id: string; background?: string };

/** 0 for black to 1 for white: the average of the colours a background is written with, also inside a drawing. */
export function brightnessOf(background: string) {
  let text = background;
  try { text = decodeURIComponent(background); } catch { /* not a drawing */ }
  const colours = text.match(/#[0-9a-f]{6}\b/gi) ?? [];
  const light = (colour: string) => [0.299, 0.587, 0.114].reduce((sum, share, at) => sum + share * parseInt(colour.slice(1 + at * 2, 3 + at * 2), 16) / 255, 0);
  return colours.length ? colours.reduce((sum, colour) => sum + light(colour), 0) / colours.length : 0.5;
}

/** Bright ones by day and dark ones by night, so that the words before them stay easy to read. A pattern takes the colour of the page. */
export const suits = ({ background }: WallChoice, night: boolean) => !background || (night ? brightnessOf(background) < 0.45 : brightnessOf(background) > 0.6);
export function pickWall<Wall extends WallChoice>(walls: Wall[], night: boolean, last: string, random: () => number = Math.random): Wall {
  const fitting = walls.filter((wall) => suits(wall, night));
  const others = fitting.filter((wall) => wall.id !== last);
  const from = others.length ? others : fitting;
  return from[Math.floor(random() * from.length)];
}
