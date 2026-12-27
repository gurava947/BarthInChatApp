// INChat's opening film: a village like in a school storybook, and a logo that puts itself together. t in seconds:
// 0 to 5 the story, 5 to 13 a round that ends exactly where it began.
const { createCanvas, loadImage, Path2D } = require("@napi-rs/canvas");
const W = 720, H = 1600, ROUND = 8, TAU = Math.PI * 2;
const clamp = (v) => Math.max(0, Math.min(1, v));
const part = (t, from, to) => clamp((t - from) / (to - from));
const out = (p) => 1 - (1 - p) ** 3;
const inOut = (p) => p * p * (3 - 2 * p);
const back = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
const mix = (a, b, p) => a + (b - a) * p;
const wave = (t, seconds, shift = 0) => Math.sin(TAU * t / seconds + shift);
const random = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

module.exports = async function film() {
  const mark = await loadImage(__dirname + "/../../public/brand/open-mark.webp");
  const canvas = createCanvas(W, H), c = canvas.getContext("2d");
  const layer = createCanvas(W, H), l = layer.getContext("2d");
  const at = (x, y, scale, turn, draw) => { c.save(); c.translate(x, y); if (turn) c.rotate(turn); c.scale(scale, Math.abs(scale)); draw(); c.restore(); };
  const fill = (style, draw) => { c.beginPath(); draw(); c.fillStyle = style; c.fill(); };
  const line = (style, width, draw, cap = "round") => { c.beginPath(); draw(); c.strokeStyle = style; c.lineWidth = width; c.lineCap = cap; c.lineJoin = "round"; c.stroke(); };
  const down = (y0, y1, ...stops) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const across = (x0, x1, ...stops) => { const g = c.createLinearGradient(x0, 0, x1, 0); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const glow = (x, y, r, ...stops) => { const g = c.createRadialGradient(x, y, 0, x, y, r); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  const dot = (style, x, y, r, ry = r) => fill(style, () => c.ellipse(x, y, r, ry, 0, 0, TAU));

  function sky(t) {
    c.fillStyle = "#fff"; c.fillRect(0, 0, W, H);
    c.globalAlpha = out(part(t, .1, 1.2));
    c.fillStyle = down(300, 1100, "rgba(255,255,255,0)", "#fff8ec", "#ffe9cc"); c.fillRect(0, 300, W, 800);
    c.globalAlpha = 1;
    const drop = -(1 - out(part(t, 0, 1.1))) * 420;
    const colours = ["#ffd9b0", "#ffc07f", "#ffa64d", "#f98a22"];
    for (let k = 0; k < 4; k++) {
      const length = W * [1.5, 1.2, 1.7, 1.3][k], move = length * ((t / ROUND) % 1);
      const edge = (x) => { const turn = TAU * (x + move) / length + k * 1.7; return 268 - 66 * k + 24 * (Math.sin(turn) + .35 * Math.sin(2 * turn + 1)) + 10 * wave(t, ROUND, k) + drop; };
      c.globalAlpha = .55 + .13 * k;
      const shape = () => { c.moveTo(0, -500); for (let x = 0; x <= W; x += 12) c.lineTo(x, edge(x)); c.lineTo(W, -500); c.closePath(); };
      fill(colours[k], shape);
      const g = c.createLinearGradient(-move, 0, -move + length * 2, 60);
      for (let n = 0; n < 2; n++) [[0, 0], [.1, .38], [.22, 0], [.38, .22], [.5, 0]].forEach(([p, a]) => g.addColorStop(Math.min(1, p + n * .5), `rgba(255,255,255,${a})`));
      fill(g, shape);
    }
    c.globalAlpha = 1;
  }

  const cloud = (x, y, s) => at(x, y, s, 0, () => { c.globalAlpha *= .95; ["#ffe3c4", "#ffffff"].forEach((style, i) => fill(style, () => { [[0, 0, 34], [36, -14, 40], [78, -4, 32], [108, 8, 22], [-28, 10, 20]].forEach(([a, b, r]) => { c.moveTo(a + r, b - i * 5); c.arc(a, b - i * 5, r, 0, TAU); }); })); });

  function ridge(style, points) { fill(style, () => { c.moveTo(-20, H + 40); c.lineTo(-20, points[0][1]); for (let i = 0; i < points.length - 1; i++) { const [x0, y0] = points[i], [x1, y1] = points[i + 1]; c.bezierCurveTo((x0 + x1) / 2, y0, (x0 + x1) / 2, y1, x1, y1); } c.lineTo(W + 20, H + 40); c.closePath(); }); }

  function palm(x, y, s, t, shift) {
    at(x, y, s, 0, () => {
      const sway = 5 * wave(t, 4, shift), top = [34 + sway, -190];
      line(across(-8, 30, "#8a5a33", "#c08a55"), 13, () => { c.moveTo(0, 0); c.quadraticCurveTo(-8, -110, ...top); });
      for (let i = 1; i < 9; i++) { const p = i / 9, q = 1 - p, bx = 2 * p * q * -8 + p * p * top[0], by = 2 * p * q * -110 + p * p * top[1]; line("rgba(80,45,20,.35)", 2, () => { c.moveTo(bx - 6, by); c.lineTo(bx + 6, by - 2); }); }
      [-2.95, -2.45, -1.95, -1.35, -.8, -.25, .2, 2.95].forEach((a, i) => {
        const turn = a + .05 * wave(t, 4, shift + i), len = 92 - (i % 3) * 8;
        const ex = top[0] + Math.cos(turn) * len, ey = top[1] + Math.sin(turn) * len * .75 + 34, mx = top[0] + Math.cos(turn) * len * .55, my = top[1] + Math.sin(turn) * len * .75 - 18;
        fill(i % 2 ? "#2f8f3e" : "#4bab46", () => { c.moveTo(...top); c.quadraticCurveTo(mx, my - 12, ex, ey); c.quadraticCurveTo(mx, my + 17, ...top); });
        line("rgba(220,255,190,.5)", 1.5, () => { c.moveTo(...top); c.quadraticCurveTo(mx, my, ex, ey); });
      });
      [[-7, 6], [6, 9], [0, 13]].forEach(([a, b]) => dot("#9a5b22", top[0] + a, top[1] + b, 7));
    });
  }

  function banyan(x, y, s, t) {
    at(x, y, s, 0, () => {
      dot("rgba(30,80,30,.18)", 0, 2, 130, 14);
      fill(across(-30, 30, "#7a4c2a", "#a9713f"), () => { c.moveTo(-34, 4); c.quadraticCurveTo(-14, -40, -22, -120); c.lineTo(24, -120); c.quadraticCurveTo(14, -40, 38, 4); c.closePath(); });
      [-70, -48, 52, 76].forEach((a, i) => line("#9a6a3d", 3, () => { c.moveTo(a, -120); c.quadraticCurveTo(a + 3 * wave(t, 4, i), -60, a + 2, -28 - i * 5); }));
      [["#2c7d38", 0, 0, 1], ["#3d9a42", -4, -14, .88], ["#63b34d", -14, -32, .62]].forEach(([style, ox, oy, k], i) => fill(style, () => [[-88, -135, 50], [-38, -172, 62], [30, -180, 64], [86, -140, 52], [0, -128, 56]].forEach(([a, b, r]) => { const px = (a + ox) + 2.5 * wave(t, 4, i + a), py = b + oy + (1 - k) * 20; c.moveTo(px + r * k, py); c.arc(px, py, r * k, 0, TAU); })));
    });
  }

  function hut(x, y, s, wall, dark) {
    at(x, y, s, 0, () => {
      dot("rgba(30,80,30,.18)", 0, 2, 92, 9);
      fill(across(-70, 70, wall, dark), () => c.roundRect(-68, -72, 136, 74, 4));
      fill("#fff6e6", () => c.rect(-68, -12, 136, 5));
      for (let i = 0; i < 9; i++) fill("#fff6e6", () => { c.moveTo(-62 + i * 15, -14); c.lineTo(-56 + i * 15, -23); c.lineTo(-50 + i * 15, -14); });
      fill("#6b3d20", () => c.roundRect(-16, -54, 32, 56, [14, 14, 0, 0])); line("#fff6e6", 3, () => c.roundRect(-18, -56, 36, 58, [16, 16, 0, 0]));
      [-46, 44].forEach((a) => { fill("#5a3a2a", () => c.roundRect(a - 9, -50, 19, 19, 3)); line("#fff6e6", 2, () => { c.roundRect(a - 9, -50, 19, 19, 3); c.moveTo(a, -50); c.lineTo(a, -31); }); });
      fill(down(-140, -60, "#e0ad5a", "#b67c35"), () => { c.moveTo(-96, -60); c.quadraticCurveTo(-52, -92, -34, -136); c.quadraticCurveTo(0, -148, 34, -136); c.quadraticCurveTo(52, -92, 96, -60); c.quadraticCurveTo(0, -78, -96, -60); });
      for (let i = -7; i <= 7; i++) line("rgba(110,65,20,.4)", 2, () => { c.moveTo(i * 4.6, -136); c.quadraticCurveTo(i * 7, -100, i * 12.4, -66 - (7 - Math.abs(i)) * .7); });
    });
  }

  const skins = ["#8d5a3a", "#a56b45", "#b97a50"];
  const limb = (style, width, x0, y0, a, b, len) => { const x1 = x0 + Math.sin(a) * len, y1 = y0 + Math.cos(a) * len, x2 = x1 + Math.sin(b) * len, y2 = y1 + Math.cos(b) * len; line(style, width, () => { c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); }); return [x2, y2]; };
  const face = (skin, hair, y = -90, look = 1) => { dot(skin, 0, y, 9.5, 10.5); fill(hair, () => { c.arc(-look, y - 2, 10.5, Math.PI * .95, TAU * 1.02); c.closePath(); }); dot("#2b1a12", look * 5, y + 1, 1.3); line("#6b3a24", 1.2, () => c.arc(look * 4, y + 3.5, 2.6, .3, 1.9)); };

  function soldier(x, y, s, phase, wavehand) {
    at(x, y, s, 0, () => {
      const step = Math.sin(phase), bob = Math.abs(Math.cos(phase)) * 2; dot("rgba(20,60,20,.2)", 0, 1, 20, 3.5); c.translate(0, -bob);
      [[-step, "#4c5430"], [step, "#5d6639"]].forEach(([k, style]) => { const f = limb(style, 9, 0, -46, k * .5, k * .5 - Math.max(0, -k) * .5, 21); line("#2a211c", 8, () => { c.moveTo(f[0] - 1, f[1] - 1); c.lineTo(f[0] + 6, f[1]); }); });
      limb("#616b3c", 7, 0, -74, -step * .55, -step * .55 + .5, 15);
      fill("#434a2a", () => c.roundRect(-20, -80, 15, 32, 5)); fill("#565f37", () => c.roundRect(-18, -86, 12, 9, 4));
      fill(across(-10, 10, "#66703f", "#818c52"), () => c.roundRect(-10, -81, 20, 38, 7));
      [[-4, -72, 4, 3], [4, -62, 5, 3], [-3, -53, 4, 2.5]].forEach(([a, b, r, q]) => dot("rgba(60,68,36,.75)", a, b, r, q));
      line("#3a2f22", 3.4, () => { c.moveTo(-9, -49); c.lineTo(9, -49); });
      face(skins[1], "#2b1a12"); fill("#4d5631", () => { c.moveTo(-12, -93); c.quadraticCurveTo(-13, -106, 1, -105); c.quadraticCurveTo(13, -104, 11, -94); c.closePath(); }); dot("#f6c453", 6, -98, 1.8);
      const h = wavehand ? limb("#7a854c", 7, 1, -75, 2.5, 2.9 + .35 * wavehand, 15) : limb("#7a854c", 7, 1, -75, step * .55, step * .55 + .5, 15); dot(skins[1], h[0], h[1], 3.8);
    });
  }

  function woman(x, y, s, t, saree, border, look, pot, shift) {
    at(x, y, s * look, 0, () => {
      const lean = .02 * wave(t, 4, shift); c.rotate(lean); dot("rgba(20,60,20,.2)", 0, 1, 22, 4);
      fill(across(-16, 16, saree[0], saree[1]), () => { c.moveTo(-9, -52); c.quadraticCurveTo(-20, -20, -18, 0); c.lineTo(18, 0); c.quadraticCurveTo(17, -25, 9, -52); c.closePath(); });
      line(border, 3, () => { c.moveTo(-17, -3); c.lineTo(17, -3); }); [-7, 0, 7].forEach((a) => line("rgba(0,0,0,.12)", 1.4, () => { c.moveTo(a * .5, -48); c.lineTo(a, -5); }));
      fill(saree[1], () => c.roundRect(-9, -80, 18, 32, 7)); fill(saree[0], () => { c.moveTo(-10, -78); c.lineTo(-1, -81); c.lineTo(10, -52); c.lineTo(4, -46); c.closePath(); }); line(border, 2, () => { c.moveTo(-1, -80); c.lineTo(9, -51); });
      face(skins[2], "#23160f"); dot("#23160f", -9, -88, 5); dot("#d3222a", 7.5, -94, 1.4);
      if (pot) { const h = limb(skins[2], 5.5, 5, -76, 2.2, 3.4, 15); dot(across(-13, 13, "#c9812a", "#f4c66a"), 0, -111, 13, 11); fill("#e2a748", () => c.roundRect(-7, -125, 14, 5, 2)); dot(skins[2], h[0], h[1], 3); }
      else { const h = limb(skins[2], 5.5, 5, -76, 1.9, 2.5 + .25 * wave(t, 2, shift), 14); dot(skins[2], h[0], h[1], 3.2); }
    });
  }

  function farmer(x, y, s, t, look) {
    at(x, y, s * look, 0, () => {
      dot("rgba(20,60,20,.2)", 0, 1, 24, 4); [-6, 6].forEach((a) => line(skins[0], 7, () => { c.moveTo(a, -22); c.lineTo(a, -2); }));
      fill(across(-14, 14, "#efe7d8", "#ffffff"), () => { c.moveTo(-10, -50); c.quadraticCurveTo(-15, -28, -12, -14); c.lineTo(12, -14); c.quadraticCurveTo(14, -30, 10, -50); c.closePath(); }); line("#e58a2c", 2, () => { c.moveTo(-12, -15); c.lineTo(12, -15); });
      fill(across(-10, 10, "#f2ead9", "#fffdf6"), () => c.roundRect(-10, -81, 20, 36, 7)); fill("#e4572e", () => { c.moveTo(-9, -80); c.lineTo(-3, -81); c.lineTo(3, -48); c.lineTo(-4, -48); c.closePath(); });
      face(skins[0], "#e9e2d6"); fill("#f28a1e", () => c.ellipse(-1, -99, 14, 8, -.12, 0, TAU)); line("#ffb35c", 2.5, () => { c.moveTo(-12, -98); c.quadraticCurveTo(0, -108, 11, -100); }); line("#efe9e0", 3, () => { c.moveTo(3, -84); c.lineTo(9, -84.5); });
      line("#8a5a2c", 3.6, () => { c.moveTo(20, 0); c.lineTo(16, -74); }); const h = limb("#f2ead9", 6, 4, -75, .5, 1.6, 13); dot(skins[0], h[0], h[1], 3.6);
      const up = limb("#fffdf6", 6, 1, -76, 2.3, 2.2 + .18 * wave(t, 4), 14); dot(skins[0], up[0], up[1], 3.6);
    });
  }

  function child(x, y, s, t, shirt, shorts, look, jump, shift, girl) {
    at(x, y, s * look, 0, () => {
      const hop = jump * Math.max(0, wave(t, 1, shift)); dot("rgba(20,60,20,.2)", 0, 1, 18 - hop * .3, 3); c.translate(0, -hop);
      [-5, 5].forEach((a) => limb(skins[1], 6, a, -26, a * .02 + hop * .02 * Math.sign(a), a * .01 - hop * .03 * Math.sign(a), 12));
      if (girl) fill(shorts, () => { c.moveTo(-8, -48); c.lineTo(-16, -20); c.lineTo(16, -20); c.lineTo(8, -48); c.closePath(); }); else fill(shorts, () => c.roundRect(-9, -40, 18, 18, 4));
      fill(shirt, () => c.roundRect(-9, -62, 18, 28, 7)); c.save(); c.translate(0, 16); c.scale(1.12, 1); face(skins[1], "#1f140e"); c.restore();
      if (girl) [-11, 11].forEach((a) => { line("#1f140e", 4, () => { c.moveTo(a * .8, -76); c.lineTo(a, -62); }); dot("#e23b55", a, -61, 3); });
      const h = limb(skins[1], 5, 5, -57, 2.4, 2.6 + .3 * wave(t, 1, shift), 12); dot(skins[1], h[0], h[1], 3); limb(skins[1], 5, -6, -57, jump ? -2.3 : -.4, jump ? -2.6 : -.2, 11);
    });
  }

  function cow(x, y, s, t) {
    at(x, y, s, 0, () => {
      dot("rgba(20,60,20,.2)", 0, 1, 52, 5); [-30, -20, 20, 30].forEach((a) => line(a % 20 ? "#d8cfc2" : "#efe8dc", 8, () => { c.moveTo(a, -26); c.lineTo(a, -2); }));
      line("#e6ddcf", 3.5, () => { c.moveTo(-41, -52); c.quadraticCurveTo(-54, -36, -48 + 7 * wave(t, 2), -16); }); dot("#6b4a35", -48 + 7 * wave(t, 2), -14, 4);
      fill(down(-66, -20, "#ffffff", "#e6ddcf"), () => { c.moveTo(-42, -56); c.quadraticCurveTo(-20, -62, 8, -60); c.quadraticCurveTo(20, -76, 32, -58); c.quadraticCurveTo(46, -40, 34, -24); c.quadraticCurveTo(0, -14, -36, -24); c.quadraticCurveTo(-48, -38, -42, -56); }); dot("#c98a55", -14, -44, 13, 9); dot("#c98a55", 14, -34, 8, 6);
      c.translate(44, -58); c.rotate(.12 * wave(t, 4)); [-1, 1].forEach((a) => line("#8b6a4a", 4, () => { c.moveTo(a * 5, -10); c.quadraticCurveTo(a * 15, -20, a * 7, -29); })); dot("#f4eee4", -11, -4, 9, 4); fill("#fffaf1", () => c.roundRect(-9, -13, 21, 30, 10)); dot("#eebfae", 3, 13, 8.5, 6); dot("#2b1a12", 4, -1, 2); line("#f28a1e", 4, () => { c.moveTo(-10, 14); c.quadraticCurveTo(-14, 22, -8, 28); });
    });
  }

  function village(t) {
    const rise = (from, far) => (1 - out(part(t, from, from + 1))) * far;
    const pop = (from, x, y, draw) => { const p = part(t, from, from + .5); if (!p) return; const k = back(p); c.save(); c.translate(x, y); c.scale(k, k); c.translate(-x, -y); draw(); c.restore(); };
    c.save(); c.translate(0, rise(.15, 700));
    dot(glow(560, 965, 190, "rgba(255,190,90,.75)", "rgba(255,205,120,.25)", "rgba(255,220,150,0)"), 560, 965, 190); dot(down(905, 1025, "#ffb347", "#ff8a2a"), 560, 965 + 4 * wave(t, ROUND), 56); c.restore();
    c.save(); c.globalAlpha = out(part(t, .5, 1.4)); cloud(66 + 12 * wave(t, ROUND), 900, .62); cloud(300 + 14 * wave(t, ROUND, 2), 938, .4); c.restore();
    c.save(); c.translate(0, rise(.2, 660)); ridge(down(930, 1150, "#b9dcd0", "#d5ebd0"), [[-20, 1010], [120, 950], [260, 1030], [420, 965], [580, 1030], [740, 960]]); c.restore();
    c.save(); c.translate(0, rise(.3, 620)); ridge(down(1010, 1200, "#8fcb8c", "#a9d98a"), [[-20, 1040], [170, 1080], [350, 1026], [540, 1074], [740, 1022]]);
    for (let i = 0; i < 26; i++) { const x = i * 29, y = 1064 + 14 * Math.sin(i * 1.9); dot(i % 2 ? "#5fae63" : "#74bd6b", x, y, 15 + 7 * random(i), 17); } c.restore();
    // The path along the hill, and the soldiers on their way.
    c.save(); c.translate(0, rise(.4, 580)); ridge(down(1080, 1240, "#6cba5c", "#8acb62"), [[-20, 1106], [180, 1132], [380, 1094], [560, 1126], [740, 1098]]);
    const hill = (x) => { const p = [[-20, 1106], [180, 1132], [380, 1094], [560, 1126], [740, 1098]]; let i = 0; while (i < 3 && x > p[i + 1][0]) i++; const q = clamp((x - p[i][0]) / (p[i + 1][0] - p[i][0])); return mix(p[i][1], p[i + 1][1], inOut(q)); };
    line("#ecd3a0", 13, () => { for (let x = -20; x <= 740; x += 15) c.lineTo(x, hill(x) + 13); });
    const space = 400, shift = space * ((t / ROUND) % 1);
    for (let n = -2; n < 3; n++) for (let k = 0; k < 3; k++) { const x = 70 + n * space + shift - k * 46; if (x > -40 && x < 760) soldier(x, hill(x) + 15, .74, TAU * t + k * .5, k === 2 ? wave(t, 1) || .01 : 0); }
    c.restore();
    c.save(); c.translate(0, rise(.5, 540)); ridge(down(1160, 1420, "#4fa84a", "#79c255"), [[-20, 1196], [200, 1180], [420, 1204], [600, 1178], [740, 1192]]); c.restore();
    pop(.95, 640, 1240, () => palm(640, 1240, .92, t, 0)); pop(1.05, 690, 1262, () => palm(692, 1262, .7, t, 2)); pop(.9, 96, 1262, () => banyan(92, 1262, .92, t));
    pop(1.1, 280, 1240, () => hut(276, 1238, .84, "#e79a5c", "#cf7b41")); pop(1.2, 520, 1256, () => hut(520, 1256, .98, "#f0b071", "#d98a4c")); pop(1.15, 398, 1232, () => palm(404, 1230, .62, t, 4));
    // Smoke of the evening meal.
    c.save(); for (let i = 0; i < 5; i++) { const p = (t / 4 + i / 5) % 1; c.globalAlpha = .4 * Math.sin(Math.PI * p) * part(t, 1.5, 2.2); dot("#ffffff", 552 + 14 * Math.sin(p * 5) + p * 16, 1110 - p * 84, 7 + 13 * p); } c.restore();
    // Fields in front, with a stream.
    c.save(); c.translate(0, rise(.6, 460)); ridge(down(1280, 1600, "#3f9a43", "#1f7d36"), [[-20, 1312], [180, 1296], [400, 1322], [580, 1300], [740, 1316]]);
    for (let i = 0; i < 9; i++) line(i % 2 ? "rgba(170,222,96,.6)" : "rgba(24,104,44,.4)", 5 + i * .9, () => { c.moveTo(-20, 1392 + i * 27); c.bezierCurveTo(160, 1362 + i * 30, 240, 1420 + i * 24, 372 - i * 6, 1400 + i * 28); });
    for (let row = 0; row < 7; row++) for (let i = 0; i < 13; i++) { const x = -4 + i * 28 + (row % 2) * 13, y = 1404 + row * 31 + 9 * Math.sin(i * .55), b = 2.6 * wave(t, 4, i * .5 + row); if (x < 352 - row * 9) line(row % 2 ? "#b9e06a" : "#8fd05c", 2.8, () => [-5, 0, 5].forEach((a) => { c.moveTo(x, y); c.quadraticCurveTo(x + a * .4, y - 9, x + a + b, y - 17); })); }
    const bank = () => { c.moveTo(470, 1326); c.bezierCurveTo(600, 1360, 380, 1420, 430, 1490); c.bezierCurveTo(460, 1540, 420, 1580, 400, 1640); c.lineTo(740, 1640); c.lineTo(740, 1548); c.bezierCurveTo(640, 1500, 700, 1420, 620, 1380); c.bezierCurveTo(580, 1354, 540, 1336, 500, 1324); c.closePath(); };
    line("#d9c48a", 12, bank); fill(down(1326, 1600, "#bfe8f2", "#4aa9d6"), bank); c.save(); c.beginPath(); bank(); c.clip();
    for (let i = 0; i < 15; i++) { const y = 1350 + i * 18, x = 480 + 170 * random(i) + 14 * wave(t, 4, i); line("rgba(255,255,255,.65)", 2.6, () => { c.moveTo(x, y); c.quadraticCurveTo(x + 15, y - 4, x + 32, y); }); }
    [[530, 1500], [610, 1540], [500, 1562]].forEach(([x, y], i) => { const yy = y + 2 * wave(t, 4, i); dot("#2f9150", x, yy + 5, 24, 7); ["#f58fb4", "#ffc1d6"].forEach((style, k) => [-1, 0, 1].forEach((a) => fill(style, () => c.ellipse(x + a * (9 - 4 * k), yy - 7 + Math.abs(a) * 3, 5, 12 - 2 * k, a * .5, 0, TAU)))); }); c.restore(); c.restore();
    // The people of the village look up at what comes together in the sky.
    pop(1.5, 176, 1300, () => farmer(182, 1312, 1.02, t, 1)); pop(1.6, 404, 1300, () => woman(404, 1318, 1, t, ["#d62f5f", "#ee5f86"], "#ffd166", -1, true, 0)); pop(1.7, 452, 1300, () => woman(446, 1326, .96, t, ["#2a6fc0", "#4b93e0"], "#ffb347", -1, false, 1));
    pop(1.65, 638, 1330, () => cow(632, 1338, .92, t)); pop(1.8, 268, 1360, () => child(262, 1376, 1.12, t, "#ff9f2e", "#28538f", 1, 9, 0, false)); pop(1.9, 326, 1360, () => child(326, 1384, 1.08, t, "#ffffff", "#e2476b", 1, 0, 1, true)); pop(1.95, 88, 1350, () => child(92, 1356, 1.04, t, "#39a0c9", "#7a4a2a", 1, 7, 2.2, false));
    // Birds, once around.
    const fly = (t % ROUND) / ROUND; if (t > .6) for (let i = 0; i < 5; i++) { const x = -160 + 1090 * fly - Math.abs(i - 2) * 24 + (i - 2) * 9, y = 900 - 80 * fly + (i - 2) * 17, f = 8 * wave(t, .5, i); line("#5b6b8c", 3.2, () => { c.moveTo(x - 13, y - f); c.quadraticCurveTo(x - 5, y - 5, x, y); c.quadraticCurveTo(x + 5, y - 5, x + 13, y - f); }); }
  }

  // The four signs of the logo, about 160 wide.
  const shadow = () => { c.shadowColor = "rgba(20,50,100,.24)"; c.shadowBlur = 22; c.shadowOffsetY = 10; };
  const clear = () => { c.shadowColor = "transparent"; };
  function lens(open, turn) {
    shadow(); dot("#fff", 0, 0, 82); clear(); c.save(); c.rotate(turn);
    const colours = ["#1b4f9c", "#2f7fd0", "#4fb0e8", "#f7a14b", "#ee7a1c", "#2f9c3c", "#7cc242"], n = colours.length, r = mix(6, 33, open);
    c.beginPath(); c.arc(0, 0, 75, 0, TAU); c.clip();
    for (let i = 0; i < n; i++) { const a = TAU * i / n, b = a + TAU / n; const p = (q, k) => [Math.cos(q) * k, Math.sin(q) * k]; const g = c.createLinearGradient(...p(a, 75), ...p(b + .6, r)); g.addColorStop(0, colours[i]); g.addColorStop(1, colours[(i + 1) % n]); fill(g, () => { c.moveTo(...p(a - .35, 80)); c.arc(0, 0, 80, a - .35, b + .5); c.quadraticCurveTo(...p(b + .55, 46), ...p(b + .4, r)); c.lineTo(...p(a + .4, r)); c.quadraticCurveTo(...p(a - .1, 44), ...p(a - .35, 80)); }); line("rgba(255,255,255,.95)", 3.5, () => { c.moveTo(...p(a + .4, r)); c.quadraticCurveTo(...p(a - .1, 44), ...p(a - .35, 80)); }); }
    fill("#fff", () => { for (let i = 0; i < n; i++) c.lineTo(Math.cos(TAU * i / n + .4) * r * 1.03, Math.sin(TAU * i / n + .4) * r * 1.03); c.closePath(); }); c.restore();
  }
  function camera(press, flash) {
    c.save(); shadow(); fill(down(-60, 60, "#2f7fd0", "#123f86"), () => { c.roundRect(-82, -42, 164, 104, 22); c.roundRect(-40, -64, 80, 40, 14); }); clear(); fill("#f58a2a", () => c.roundRect(-70, -52 + press * 6, 24, 12, 4)); fill("rgba(255,255,255,.16)", () => c.roundRect(-82, -42, 164, 34, [22, 22, 0, 0]));
    dot("#fff", 0, 10, 42); dot(glow(-8, 0, 40, "#7ec4f5", "#2a6fc0", "#0f3575"), 0, 10, 33); dot("rgba(255,255,255,.85)", -11, -3, 8); dot("#fff", 58, -20, 9); c.restore();
    if (flash > 0) { c.save(); c.globalAlpha = Math.sin(Math.PI * flash); const r = 50 + 100 * flash; dot(glow(58, -20, r, "#ffffff", "rgba(255,240,200,.75)", "rgba(255,230,170,0)"), 58, -20, r); for (let i = 0; i < 8; i++) { const a = i * TAU / 8; line("rgba(255,205,110,.9)", 5, () => { c.moveTo(58 + Math.cos(a) * r * .5, -20 + Math.sin(a) * r * .5); c.lineTo(58 + Math.cos(a) * r * .8, -20 + Math.sin(a) * r * .8); }); } c.restore(); }
  }
  function play(rings) {
    for (let i = 0; i < 3; i++) { const p = (rings + i / 3) % 1; if (rings > 0) { c.save(); c.globalAlpha = (1 - p) * .55; line("#2fae48", 5, () => c.arc(0, 0, 58 + 62 * p, 0, TAU)); c.restore(); } }
    const shape = (k) => { c.moveTo(-34 * k, -58 * k); c.quadraticCurveTo(-52 * k, -64 * k, -52 * k, -42 * k); c.lineTo(-52 * k, 42 * k); c.quadraticCurveTo(-52 * k, 64 * k, -34 * k, 58 * k); c.lineTo(54 * k, 14 * k); c.quadraticCurveTo(72 * k, 0, 54 * k, -14 * k); c.closePath(); };
    c.save(); shadow(); fill(down(-60, 60, "#6fcf4f", "#148a2c"), () => shape(1.12)); clear(); c.globalAlpha = .4; line("#eaffdc", 5, () => shape(.72)); c.restore();
  }
  function shield(lit) {
    const shape = (k) => { c.moveTo(0, -80 * k); c.bezierCurveTo(24 * k, -64 * k, 46 * k, -58 * k, 66 * k, -56 * k); c.bezierCurveTo(70 * k, 8 * k, 46 * k, 56 * k, 0, 80 * k); c.bezierCurveTo(-46 * k, 56 * k, -70 * k, 8 * k, -66 * k, -56 * k); c.bezierCurveTo(-46 * k, -58 * k, -24 * k, -64 * k, 0, -80 * k); c.closePath(); };
    if (lit > 0 && lit < 1) { c.save(); c.globalAlpha = 1 - lit; line("#4fb0e8", 6, () => shape(1 + .5 * lit)); c.restore(); }
    c.save(); shadow(); fill(down(-80, 80, "#3f95e4", "#123f86"), () => shape(1)); clear(); line("#fff", 6, () => shape(.8)); c.save(); c.beginPath(); shape(.74); c.clip(); c.fillStyle = "rgba(255,255,255,.18)"; c.fillRect(0, -90, 90, 180); c.restore();
    line("#fff", 7, () => { c.arc(0, -8, 14, Math.PI, 0); c.lineTo(14, 2); c.moveTo(-14, -8); c.lineTo(-14, 2); }); fill("#fff", () => c.roundRect(-22, 0, 44, 33, 8)); dot("#f58a2a", 0, 14, 5.5); line("#f58a2a", 4.5, () => { c.moveTo(0, 14); c.lineTo(0, 23); }); c.restore();
  }

  const CX = 360, CY = 612, K = 590 / 545;
  const place = (u, v) => [CX + (u - 272.5) * K, CY + (v - 217.5) * K];
  // start: where a sign comes in from; stand: where it shows what it does; end: its place in the logo.
  const signs = [
    { draw: (t) => lens(inOut(part(t, 1.0, 1.7)) * (1 - .35 * part(t, 1.8, 2.3)), mix(-9, 0, out(part(t, .5, 1.3))) + 2.2 * inOut(part(t, 1.7, 2.6))), from: .5, start: [-130, 470], stand: [186, 470], end: place(152, 138), size: 46 / 82, light: "#2f7fd0", hop: 0 },
    { draw: (t) => camera(Math.sin(Math.PI * part(t, 1.6, 1.85)), part(t, 1.7, 2.25)), from: .95, start: [860, 455], stand: [534, 470], end: place(361, 128), size: 44 / 82, light: "#ff9933", hop: 90 },
    { draw: (t) => play(part(t, 2.0, 3.4) * 2), from: 1.4, start: [-140, 760], stand: [196, 742], end: place(276, 219), size: .62, light: "#35b04a", hop: 120 },
    { draw: (t) => shield(part(t, 2.4, 3.0)), from: 1.8, start: [860, 770], stand: [528, 744], end: place(387, 316), size: 24 / 80, light: "#4fb0e8", hop: 60 },
  ];
  const JOIN = 2.95, JOINED = 3.85;
  function where(sign, t) {
    const come = part(t, sign.from, sign.from + .75), e = out(come);
    let x = mix(sign.start[0], sign.stand[0], e), y = mix(sign.start[1], sign.stand[1], e) - sign.hop * Math.sin(Math.PI * come) + 5 * Math.sin(t * 5 + sign.from * 4) * come, size = 1;
    const p = part(t, JOIN, JOINED);
    if (p) { const q = inOut(p), r0 = Math.hypot(sign.stand[0] - CX, sign.stand[1] - CY), a0 = Math.atan2(sign.stand[1] - CY, sign.stand[0] - CX), r1 = Math.hypot(sign.end[0] - CX, sign.end[1] - CY), a1 = Math.atan2(sign.end[1] - CY, sign.end[0] - CX); let turn = a1 - a0; while (turn < Math.PI) turn += TAU; const a = a0 + turn * q, r = mix(r0, r1, q) + 46 * Math.sin(Math.PI * q); x = CX + Math.cos(a) * r; y = CY + Math.sin(a) * r; size = mix(1, sign.size, q); }
    return [x, y, size];
  }

  function logo(t) {
    const glowIn = out(part(t, .6, 1.8)); c.save(); c.globalAlpha = glowIn; c.save(); c.translate(CX, CY); c.scale(1, .82); dot(glow(0, 0, 370, "rgba(255,255,255,.98)", "rgba(255,255,255,.72)", "rgba(255,255,255,0)"), 0, 0, 370); c.restore(); c.restore();
    // The whole logo is wound around the four signs.
    const wind = inOut(part(t, 3.45, 4.25));
    if (wind > 0) {
      const u = t % 4, still = part(t, 4.2, 5), hit = part(t, 4.15, 4.6);
      l.setTransform(1, 0, 0, 1, 0, 0); l.clearRect(0, 0, W, H);
      l.translate(CX, CY + 5 * wave(t, 4) * still); l.rotate(.045 * wave(t, ROUND) * still); const k = K * (1 + .025 * wave(t, 4) * still + .09 * Math.sin(Math.PI * hit)); l.scale(k, k); l.translate(-272.5, -217.5);
      l.drawImage(mark, 0, 0);
      l.save(); l.beginPath(); l.arc(152, 138, 44, 0, TAU); l.clip(); l.translate(152, 138); l.rotate(TAU * inOut(part(u, .4, 3)) * (t > 4.6 ? 1 : 0)); l.translate(-152, -138); l.drawImage(mark, 0, 0); l.restore();
      const shine = t < 5 ? part(t, 4.25, 4.95) : part(u, 2.4, 3.7);
      if (shine > 0 && shine < 1) { l.save(); l.globalCompositeOperation = "source-atop"; l.translate(-160 + 900 * inOut(shine), 0); l.rotate(.42); const g = l.createLinearGradient(-60, 0, 60, 0); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(.5, "rgba(255,255,255,.75)"); g.addColorStop(1, "rgba(255,255,255,0)"); l.fillStyle = g; l.fillRect(-60, -500, 120, 1400); l.restore(); }
      if (still > 0) {
        l.save(); for (let i = 0; i < 3; i++) { const p = (t / 2 + i / 3) % 1; l.globalAlpha = .55 * Math.min(1, p * 4) * (1 - p) * still; l.strokeStyle = "#2fae48"; l.lineWidth = 4; l.beginPath(); l.arc(276, 219, 66 * (.45 + .55 * p), 0, TAU); l.stroke(); } l.restore();
        const f = part(u, .7, 1.3); if (f > 0 && f < 1) { const r = 14 + 40 * f; l.save(); l.globalAlpha = Math.sin(Math.PI * f) * still; const g = l.createRadialGradient(361, 132, 0, 361, 132, r); g.addColorStop(0, "#fff"); g.addColorStop(.35, "rgba(207,230,255,.95)"); g.addColorStop(1, "rgba(207,230,255,0)"); l.fillStyle = g; l.beginPath(); l.arc(361, 132, r, 0, TAU); l.fill(); l.restore(); }
        [[387, 316, 23, 1.5], [98, 94, 12, 1.9]].forEach(([x, y, s, from]) => { const p = part(u, from, from + 1.1); if (p <= 0 || p >= 1) return; const shape = new Path2D("M0-1C.3-.8.6-.7.85-.68.9.1.6.7 0 1-.6.7-.9.1-.85-.68-.6-.7-.3-.8 0-1Z"); l.save(); l.translate(x, y); l.scale(s, s); l.globalAlpha = .65 * Math.sin(Math.PI * p) * still; l.fillStyle = "#fff"; l.fill(shape); const g = 1 + 1.1 * out(p); l.scale(g, g); l.globalAlpha = (1 - p) * still; l.strokeStyle = "#fff"; l.lineWidth = 3 / s / g; l.stroke(shape); l.restore(); });
      }
      if (wind < 1) { l.setTransform(1, 0, 0, 1, 0, 0); l.globalCompositeOperation = "destination-in"; l.fillStyle = "#000"; const g = l.createConicGradient(-.6, CX, CY), end = .5 * wind; [0, .5].forEach((a) => { const soft = .07 * Math.sin(Math.PI * wind) + .001; g.addColorStop(a, a ? "rgba(0,0,0,0)" : "rgba(0,0,0,1)"); if (a) g.addColorStop(a, "rgba(0,0,0,1)"); g.addColorStop(a + Math.max(0, end - soft), "rgba(0,0,0,1)"); g.addColorStop(a + end, "rgba(0,0,0,0)"); }); g.addColorStop(1, "rgba(0,0,0,0)"); l.fillStyle = g; l.fillRect(0, 0, W, H); l.globalCompositeOperation = "source-over"; }
      c.drawImage(layer, 0, 0);
    }
    signs.forEach((sign) => {
      if (t < sign.from || t > 4.25) return;
      if (t > JOIN) for (let i = 0; i < 22; i++) { const a = where(sign, t - i * .013), b = where(sign, t - (i + 1) * .013); c.save(); c.globalAlpha = .75 * (1 - i / 22) * (1 - part(t, 3.8, 4.15)); line(sign.light, 26 * (1 - i / 22) * a[2] + 2, () => { c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); }, "butt"); c.restore(); }
      const [x, y, size] = where(sign, t); c.save(); c.globalAlpha = 1 - part(t, 3.85, 4.2); at(x, y, size * back(part(t, sign.from, sign.from + .6)), 0, () => sign.draw(t)); c.restore();
    });
    const burst = part(t, 4.1, 4.9);
    if (burst > 0 && burst < 1) { c.save(); c.globalAlpha = 1 - burst; line("#ffc46b", 7 * (1 - burst) + 1, () => c.ellipse(CX, CY, 230 + 170 * out(burst), 190 + 150 * out(burst), 0, 0, TAU)); for (let i = 0; i < 34; i++) { const a = TAU * i / 34 + random(i) * .2, r = 240 + (90 + 90 * random(i + 50)) * out(burst); dot(["#ff9933", "#2f7fd0", "#2f9c3c", "#f6c453"][i % 4], CX + Math.cos(a) * r, CY + Math.sin(a) * r * .84, 3 + 5 * random(i + 9)); } c.restore(); }
  }

  return { W, H, canvas, frame(t) { sky(t); village(t); logo(t); return canvas; } };
};
