// A picture of something on the page: its boxes, photos and words, each drawn where it stands.
// Browsers do not hand out such a picture themselves.

type Pen = CanvasRenderingContext2D;
type Area = { x: number; y: number; w: number; h: number };

/** A straight CSS gradient as canvas paint. Anything else gives null. */
function gradient(pen: Pen, css: string, { x, y, w, h }: Area) {
  const inside = /^linear-gradient\((.*)\)$/.exec(css.trim())?.[1];
  if (!inside) return null;
  const parts = inside.split(/,(?![^(]*\))/).map((part) => part.trim());
  const named: Record<string, number> = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to bottom right": 135, "to bottom left": 225, "to top left": 315 };
  const degrees = /^(-?[\d.]+)deg/.exec(parts[0]);
  const angle = degrees ? Number(degrees[1]) : named[parts[0]];
  if (angle !== undefined) parts.shift();
  const turn = (angle ?? 180) * Math.PI / 180;
  const reach = (Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn))) / 2;
  const [dx, dy] = [Math.sin(turn) * reach, -Math.cos(turn) * reach];
  const paint = pen.createLinearGradient(x + w / 2 - dx, y + h / 2 - dy, x + w / 2 + dx, y + h / 2 + dy);
  try {
    parts.forEach((part, index) => {
      const [, color, at] = /^(.*?)(?:\s+(-?[\d.]+)%)?$/.exec(part) ?? [];
      paint.addColorStop(at === undefined ? index / Math.max(1, parts.length - 1) : Math.min(1, Math.max(0, Number(at) / 100)), color);
    });
    return paint;
  } catch {
    return null;
  }
}

/** The words of one text node, each where the browser put it. */
function words(pen: Pen, node: Text, style: CSSStyleDeclaration, from: DOMRect) {
  if (!node.data.trim()) return;
  pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  pen.fillStyle = style.color;
  pen.textBaseline = "alphabetic";
  const range = document.createRange();
  const put = (start: number, text: string) => {
    range.setStart(node, start);
    range.setEnd(node, start + text.length);
    const boxes = range.getClientRects();
    if (boxes.length > 1 && text.length > 1) {
      let at = start;
      for (const letter of text) { put(at, letter); at += letter.length; }
      return;
    }
    const box = boxes[0];
    if (!box?.width) return;
    const size = pen.measureText(text);
    pen.fillText(text, box.left - from.left, box.top - from.top + (box.height + size.fontBoundingBoxAscent - size.fontBoundingBoxDescent) / 2);
  };
  for (const match of node.data.matchAll(/\S+/g)) put(match.index, match[0]);
}

/** A photo, cut to fill its box the way the page shows it. */
function photo(pen: Pen, image: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, fit: string, { x, y, w, h }: Area) {
  const [iw, ih] = image instanceof HTMLImageElement ? [image.naturalWidth, image.naturalHeight] : image instanceof HTMLVideoElement ? [image.videoWidth, image.videoHeight] : [image.width, image.height];
  if (!iw || !ih) return;
  const scale = fit === "contain" ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  const [dw, dh] = fit === "fill" ? [w, h] : [iw * scale, ih * scale];
  pen.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function paint(pen: Pen, element: Element, from: DOMRect, photos: boolean) {
  const style = getComputedStyle(element);
  const box = element.getBoundingClientRect();
  if (style.display === "none" || style.visibility === "hidden" || !box.width || !box.height) return;
  const area = { x: box.left - from.left, y: box.top - from.top, w: box.width, h: box.height };
  pen.save();
  pen.globalAlpha *= Number(style.opacity);
  const round = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius]
    .map((value) => value.includes("%") ? Number.parseFloat(value) / 100 * Math.min(box.width, box.height) : Number.parseFloat(value) || 0);
  const shape = new Path2D();
  shape.roundRect(area.x, area.y, area.w, area.h, round);
  pen.fillStyle = style.backgroundColor;
  pen.fill(shape);
  const shade = gradient(pen, style.backgroundImage, area);
  if (shade) { pen.fillStyle = shade; pen.fill(shape); }
  if (/hidden|clip/.test(style.overflow) || element instanceof HTMLImageElement) pen.clip(shape);
  if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement || element instanceof HTMLCanvasElement) {
    if (photos) photo(pen, element, style.objectFit, area);
    else { pen.fillStyle = "#8a8f98"; pen.fill(shape); }
  } else if (element instanceof SVGSVGElement) {
    const view = element.viewBox.baseVal;
    pen.translate(area.x, area.y);
    if (view?.width) { pen.scale(area.w / view.width, area.h / view.height); pen.translate(-view.x, -view.y); }
    for (const line of element.querySelectorAll("path")) {
      const ink = getComputedStyle(line);
      const way = new Path2D(line.getAttribute("d") ?? "");
      if (ink.fill !== "none") { pen.fillStyle = ink.fill; pen.fill(way); }
      if (ink.stroke !== "none") { pen.strokeStyle = ink.stroke; pen.lineWidth = Number.parseFloat(ink.strokeWidth) || 1; pen.stroke(way); }
    }
  } else {
    for (const child of element.childNodes) {
      if (child instanceof Text) words(pen, child, style, from);
      else if (child instanceof Element) paint(pen, child, from, photos);
    }
  }
  pen.restore();
}

/** The element as a canvas, `scale` dots to a pixel. Photos from another site would lock the canvas, so they can be left out. */
export function snapshot(element: HTMLElement, scale: number, photos = true) {
  const from = element.getBoundingClientRect();
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(from.width * scale));
  canvas.height = Math.max(1, Math.round(from.height * scale));
  const pen = canvas.getContext("2d", { willReadFrequently: false });
  if (pen) {
    pen.scale(scale, scale);
    paint(pen, element, from, photos);
  }
  return canvas;
}
