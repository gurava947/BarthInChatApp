// Liquid glass: whatever is behind the bottom bar, the message box or a menu bends near the edges, like
// looking through a thick drop of water. Each piece of glass gets an SVG filter made to its own size.
// Only Chrome and its relatives can bend the page; every other browser shows plain frosted glass instead.

/** Which elements bend, the CSS variable that holds their filter, and the setting that allows it. */
const pieces = [
  { selector: ".so-nav", variable: "--bar-fx", part: "bars", bend: 46, blur: 2.5 },
  { selector: ".composer, .chat-tray", variable: "--box-fx", part: "box", bend: 40, blur: 2.5 },
  { selector: ".tg-menu, .chat-more-menu, .message-menu, .select-menu, .toast", variable: "--pop-fx", part: "menus", bend: 38, blur: 7 },
];

const canBend = /Chrome\//.test(navigator.userAgent) && CSS.supports("backdrop-filter", "url(#a) blur(1px)");
const filters = new Map<string, SVGElement>();
let shelf: SVGSVGElement | null = null;

/** A picture of the bend: red and green say how far to look sideways and up or down from each dot. */
function drawLens(width: number, height: number, radius: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (!pen) return "";
  const picture = pen.createImageData(width, height);
  const rim = Math.min(30, radius);
  for (let y = 0, at = 0; y < height; y += 1) for (let x = 0; x < width; x += 1, at += 4) {
    // The straight-edged middle of the shape; outside it, how far and which way the nearest part of it lies.
    const dx = Math.min(Math.max(x + 0.5, radius), width - radius) - (x + 0.5);
    const dy = Math.min(Math.max(y + 0.5, radius), height - radius) - (y + 0.5);
    const away = Math.hypot(dx, dy);
    const depth = Math.min(1, Math.max(0, (radius - away) / rim));
    const strength = away ? 1 - Math.sqrt(1 - (1 - depth) ** 2) : 0;
    picture.data[at] = 127.5 + (away ? dx / away : 0) * strength * 127.5;
    picture.data[at + 1] = 127.5 + (away ? dy / away : 0) * strength * 127.5;
    picture.data[at + 2] = 128;
    picture.data[at + 3] = 255;
  }
  pen.putImageData(picture, 0, 0);
  return canvas.toDataURL();
}

function bendFilter(width: number, height: number, radius: number, bend: number, blur: number) {
  const id = `liquid-${width}-${height}-${radius}-${bend}`;
  if (filters.has(id)) return id;
  const lens = drawLens(width, height, radius);
  if (!lens) return "";
  if (!shelf) {
    shelf = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    shelf.setAttribute("width", "0");
    shelf.setAttribute("height", "0");
    shelf.setAttribute("aria-hidden", "true");
    shelf.style.cssText = "position:fixed;pointer-events:none";
    document.body.append(shelf);
  }
  const holder = document.createElementNS("http://www.w3.org/2000/svg", "g");
  holder.innerHTML = `<filter id="${id}" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>
    <feImage href="${lens}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" result="lens"/>
    <feDisplacementMap in="soft" in2="lens" scale="${bend * 2}" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`;
  shelf.append(holder);
  filters.set(id, holder);
  if (filters.size > 24) {
    const [oldest, element] = filters.entries().next().value!;
    element.remove();
    filters.delete(oldest);
  }
  return id;
}

const worn = new Map<HTMLElement, typeof pieces[number]>();

function fit(element: HTMLElement) {
  const piece = worn.get(element);
  if (!piece) return;
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const radius = Math.round(Math.min(parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, width / 2, height / 2));
  const allowed = document.documentElement.dataset.glass?.includes(piece.part);
  const id = allowed && radius >= 8 && width && height && width * height < 400_000 ? bendFilter(width, height, radius, piece.bend, piece.blur) : "";
  if (id) element.style.setProperty(piece.variable, `url(#${id}) saturate(1.6) brightness(var(--liquid-light, 1))`);
  else element.style.removeProperty(piece.variable);
}

let sizes: ResizeObserver | null = null;
let page: MutationObserver | null = null;
let waiting = 0;

function look() {
  waiting = 0;
  for (const [element] of worn) if (!element.isConnected) { sizes?.unobserve(element); worn.delete(element); }
  for (const piece of pieces) for (const element of document.querySelectorAll<HTMLElement>(piece.selector)) {
    if (worn.has(element)) continue;
    worn.set(element, piece);
    sizes?.observe(element);
  }
}

/** Starts or stops bending. Called whenever the look of the app is chosen. */
export function setLiquid(on: boolean) {
  if (!canBend) return;
  if (!on) {
    page?.disconnect();
    sizes?.disconnect();
    page = sizes = null;
    for (const [element, piece] of worn) element.style.removeProperty(piece.variable);
    worn.clear();
    return;
  }
  if (page) { for (const [element] of worn) fit(element); return; }
  sizes = new ResizeObserver((entries) => { for (const entry of entries) fit(entry.target as HTMLElement); });
  page = new MutationObserver(() => { waiting ||= requestAnimationFrame(look); });
  page.observe(document.body, { childList: true, subtree: true });
  look();
}
