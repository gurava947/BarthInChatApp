// How a deleted message (or chat, post…) leaves the screen. The person picks one in Settings.
import { animationsEnabled, buzz, getPrefs, playSound, type DeleteAnimation } from "./prefs";

type Restore = () => void;
type Piece = { row: HTMLElement; bubble: HTMLElement; box: DOMRect; color: string };

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
/** Waits for animations, but never longer than `limit`: hidden tabs pause them. */
const finish = (animations: Animation[], limit: number) => Promise.race([Promise.all(animations.map((item) => item.finished.catch(() => undefined))), wait(limit)]);
const between = (low: number, high: number) => low + Math.random() * (high - low);

function pieceOf(row: HTMLElement): Piece {
  const bubble = row.querySelector<HTMLElement>(".message-bubble") ?? row;
  const style = getComputedStyle(bubble);
  // Gradient bubbles have no background colour, so take the first colour of the gradient.
  const color = style.backgroundColor !== "rgba(0, 0, 0, 0)" ? style.backgroundColor : /rgba?\([^)]+\)/.exec(style.backgroundImage)?.[0] ?? "#8a8a8a";
  return { row, bubble, box: bubble.getBoundingClientRect(), color };
}

/** Closes the gap the rows leave. */
async function collapse(rows: HTMLElement[]): Promise<Animation[]> {
  const closing = rows.map((row) => {
    const { height } = row.getBoundingClientRect();
    row.style.overflow = "hidden";
    return row.animate([{ height: `${height}px` }, { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 }], { duration: 220, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
  });
  await finish(closing, 420);
  return closing;
}

/** A see-through drawing sheet over the whole screen, for particles. */
async function draw(duration: number, paint: (pen: CanvasRenderingContext2D, progress: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.className = "dust-canvas";
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = window.innerWidth * scale;
  canvas.height = window.innerHeight * scale;
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  document.body.append(canvas);
  pen.scale(scale, scale);
  await new Promise<void>((resolve) => {
    let start = 0;
    const frame = (time: number) => {
      start ||= time;
      const progress = (time - start) / duration;
      pen.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (progress >= 1) return resolve();
      paint(pen, progress);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    window.setTimeout(resolve, duration + 200);
  });
  canvas.remove();
}

async function dust(pieces: Piece[]) {
  const budget = Math.floor(Math.min(2600, pieces.length * 900) / pieces.length);
  const grains = pieces.flatMap(({ box, color }) => Array.from({ length: budget }, () => {
    const x = box.left + Math.random() * box.width;
    return { x, y: box.top + Math.random() * box.height, color, delay: ((x - box.left) / box.width) * 0.45, vx: between(20, 95), vy: between(-60, 14), size: between(0.8, 2.6) };
  }));
  const fades = pieces.map(({ bubble }) => bubble.animate([{ opacity: 1, clipPath: "inset(-20px 0 -20px 0)" }, { opacity: 0.15, clipPath: "inset(-20px 0 -20px 100%)" }], { duration: 430, easing: "linear", fill: "forwards" }));
  await draw(720, (pen, progress) => {
    for (const grain of grains) {
      const life = (progress - grain.delay) / 0.55;
      if (life <= 0 || life >= 1) continue;
      pen.globalAlpha = 1 - life;
      pen.fillStyle = grain.color;
      pen.fillRect(grain.x + grain.vx * life, grain.y + grain.vy * life + Math.sin(life * 6 + grain.x) * 2, grain.size, grain.size);
    }
  });
  return fades;
}

async function slide(pieces: Piece[]) {
  const moves = pieces.map(({ row, bubble }) => {
    const side = row.classList.contains("theirs") ? -1 : 1;
    return bubble.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${side * 90}px) scale(.94)` }], { duration: 260, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" });
  });
  await finish(moves, 460);
  return moves;
}

/** Cuts a bubble into glass pieces around the point where it was hit, and lets them fall. */
async function shatter(pieces: Piece[]) {
  const moves: Animation[] = [];
  const layers: HTMLElement[] = [];
  for (const { row, bubble, box } of pieces) {
    const rowBox = row.getBoundingClientRect();
    const layer = document.createElement("div");
    layer.className = "shard-layer";
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, { left: `${box.left - rowBox.left}px`, top: `${box.top - rowBox.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const hit = [between(32, 68), between(30, 70)];
    const edge = [[0, 0], [between(18, 30), 0], [between(44, 58), 0], [between(72, 86), 0], [100, 0], [100, between(35, 65)], [100, 100], [between(70, 84), 100], [between(44, 58), 100], [between(16, 30), 100], [0, 100], [0, between(35, 65)]];
    const ring = edge.map(([x, y]) => { const reach = between(0.4, 0.62); return [hit[0] + (x - hit[0]) * reach, hit[1] + (y - hit[1]) * reach]; });
    const shapes = edge.flatMap((point, index) => {
      const next = (index + 1) % edge.length;
      return [[hit, ring[index], ring[next]], [ring[index], point, edge[next], ring[next]]];
    });
    for (const shape of shapes) {
      const shard = bubble.cloneNode(true) as HTMLElement;
      Object.assign(shard.style, { position: "absolute", inset: "0", width: `${box.width}px`, height: `${box.height}px`, maxWidth: "none", margin: "0", clipPath: `polygon(${shape.map(([x, y]) => `${x}% ${y}%`).join(",")})` });
      const cx = shape.reduce((sum, [x]) => sum + x, 0) / shape.length;
      const cy = shape.reduce((sum, [, y]) => sum + y, 0) / shape.length;
      shard.style.transformOrigin = `${cx}% ${cy}%`;
      layer.append(shard);
      const dx = (cx - hit[0]) / 100 * box.width * between(0.25, 0.6) + between(-12, 12);
      const dy = (cy - hit[1]) / 100 * box.height * 0.5;
      const spin = between(-150, 150);
      moves.push(shard.animate([
        { transform: "none", filter: "brightness(1.5)", opacity: 1 },
        { transform: `translate(${dx * 0.22}px, ${dy * 0.4}px) rotate(${spin * 0.05}deg)`, filter: "brightness(1)", opacity: 1, offset: 0.2, easing: "cubic-bezier(.5, 0, .9, .5)" },
        { transform: `translate(${dx}px, ${dy + between(110, 190)}px) rotate(${spin}deg) scale(.8)`, opacity: 0 },
      ], { duration: between(620, 820), easing: "ease-out", fill: "forwards" }));
    }
    row.classList.add("has-shards");
    bubble.style.visibility = "hidden";
    row.append(layer);
    layers.push(layer);
  }
  await finish(moves, 1000);
  layers.forEach((layer) => layer.remove());
  return moves;
}

/** Scrunches a bubble into a paper ball that is thrown away. */
async function crumple(pieces: Piece[]) {
  const moves: Animation[] = [];
  const creases: HTMLElement[] = [];
  const outline = [[0, 0], [25, 0], [50, 0], [75, 0], [100, 0], [100, 33], [100, 66], [100, 100], [75, 100], [50, 100], [25, 100], [0, 100], [0, 66], [0, 33]];
  const polygon = (points: number[][]) => `polygon(${points.map(([x, y]) => `${x.toFixed(1)}% ${y.toFixed(1)}%`).join(",")})`;
  const rough = (amount: number) => outline.map(([x, y]) => { const pull = between(0, amount); return [x + (50 - x) * pull, y + (50 - y) * pull]; });
  const ball = outline.map((_, index) => { const turn = Math.PI * 1.25 + index / outline.length * Math.PI * 2; const reach = between(42, 50); return [50 + Math.cos(turn) * reach, 50 + Math.sin(turn) * reach]; });
  for (const { row, bubble, box } of pieces) {
    const crease = document.createElement("i");
    crease.className = "paper-crease";
    bubble.append(crease);
    creases.push(crease);
    const sx = Math.min(0.9, 40 / box.width);
    const sy = Math.min(1, 40 / box.height);
    const way = row.classList.contains("theirs") ? -1 : 1;
    moves.push(crease.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: "forwards" }));
    moves.push(bubble.animate([
      { clipPath: polygon(outline), transform: "none", opacity: 1 },
      { clipPath: polygon(rough(0.16)), transform: `scale(${(1 + sx) / 2 + 0.2}, ${(1 + sy) / 2}) rotate(${way * 2}deg)`, opacity: 1, offset: 0.28 },
      { clipPath: polygon(rough(0.34)), transform: `scale(${sx * 1.7}, ${sy}) rotate(${way * -7}deg)`, opacity: 1, offset: 0.48 },
      { clipPath: polygon(ball), transform: `scale(${sx}, ${sy}) rotate(${way * 8}deg)`, opacity: 1, offset: 0.62 },
      { clipPath: polygon(ball), transform: `translateY(-26px) scale(${sx}, ${sy})`, opacity: 1, offset: 0.74 },
      { clipPath: polygon(ball), transform: `translate(${way * 90}px, 80px) scale(${sx * 0.5}, ${sy * 0.5})`, opacity: 0 },
    ], { duration: 820, easing: "ease-in-out", fill: "forwards" }));
  }
  await finish(moves, 1000);
  creases.forEach((crease) => crease.remove());
  return moves;
}

/** Swells a bubble until it pops into droplets. */
async function pop(pieces: Piece[]) {
  const moves = pieces.map(({ bubble }) => bubble.animate([
    { transform: "none", opacity: 1 },
    { transform: "scale(1.05, .95)", opacity: 1, offset: 0.3 },
    { transform: "scale(.98, 1.08)", opacity: 1, offset: 0.55 },
    { transform: "scale(1.14)", opacity: 1, offset: 0.86 },
    { transform: "scale(1.22)", opacity: 0 },
  ], { duration: 300, easing: "ease-in-out", fill: "forwards" }));
  await finish(moves, 480);
  const drops = pieces.flatMap(({ box, color }) => Array.from({ length: Math.min(36, Math.floor(160 / pieces.length) + 8) }, () => {
    const turn = Math.random() * Math.PI * 2;
    const x = box.left + box.width / 2 + Math.cos(turn) * box.width * 0.52;
    const y = box.top + box.height / 2 + Math.sin(turn) * box.height * 0.55;
    const speed = between(26, 88);
    return { x, y, color, vx: Math.cos(turn) * speed, vy: Math.sin(turn) * speed - 18, size: between(1.5, 5) };
  }));
  await draw(440, (pen, progress) => {
    const eased = 1 - (1 - progress) ** 3;
    for (const drop of drops) {
      pen.globalAlpha = 1 - progress;
      pen.fillStyle = drop.color;
      pen.beginPath();
      pen.arc(drop.x + drop.vx * eased, drop.y + drop.vy * eased + 60 * progress * progress, drop.size * (1 - progress * 0.5), 0, Math.PI * 2);
      pen.fill();
    }
    pen.globalAlpha = (1 - progress) * 0.7;
    pen.lineWidth = 2;
    for (const { box, color } of pieces) {
      pen.strokeStyle = color;
      pen.beginPath();
      pen.ellipse(box.left + box.width / 2, box.top + box.height / 2, box.width / 2 * (1.1 + eased * 0.3), box.height / 2 * (1.2 + eased), 0, 0, Math.PI * 2);
      pen.stroke();
    }
  });
  return moves;
}

const effects = { dust, slide, shatter, crumple, pop };
const sounds = { dust: "dust", slide: "dust", shatter: "glass", crumple: "paper", pop: "pop" } as const;

/**
 * Plays the chosen delete animation on everything the selector finds, then closes the gap.
 * Returns a function that puts the elements back if the delete fails or is undone.
 */
export async function dissolve(selector: string, choice?: DeleteAnimation): Promise<Restore> {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(selector));
  if (!rows.length) return () => undefined;
  let style = choice ?? getPrefs().deleteAnimation;
  if (style === "none" || !animationsEnabled()) {
    // No motion: just hide the rows, so an undo can bring them back.
    rows.forEach((row) => { row.style.display = "none"; });
    return () => rows.forEach((row) => { row.style.display = ""; });
  }
  // Rows scrolled out of view are only folded away, and large selections use the light effect.
  const shown = rows.filter((row) => { const box = row.getBoundingClientRect(); return box.bottom > 0 && box.top < window.innerHeight; });
  if ((style === "shatter" || style === "crumple") && shown.length > 8) style = "dust";
  playSound(sounds[style]);
  buzz(14);
  const moves = shown.length ? await effects[style](shown.map(pieceOf)) : [];
  const closing = await collapse(rows);
  return () => {
    [...moves, ...closing].forEach((item) => item.cancel());
    rows.forEach((row) => {
      row.style.overflow = "";
      row.classList.remove("has-shards");
      const bubble = row.querySelector<HTMLElement>(".message-bubble") ?? row;
      bubble.style.visibility = "";
    });
  };
}
