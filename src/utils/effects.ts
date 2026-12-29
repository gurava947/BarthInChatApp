// How a message comes apart: dust, broken glass, crumpled paper, a burst bubble. The graphics chip draws it
// from a picture of the message, so the colours are its own and it moves as often as the screen can show.
import { isSlow } from "./frames";
import { t } from "../i18n";
import { snapshot } from "./snapshot";

export type Effect = "dust" | "shatter" | "crumple" | "pop";
export type Piece = { row: HTMLElement; bubble: HTMLElement; box: DOMRect; way: 1 | -1 };

const shared = `#version 300 es
precision highp float;
uniform vec4 box;
uniform vec2 view;
uniform float time, scale, seed, way;
float chance(vec2 p) { return fract(sin(dot(p + seed, vec2(12.9898, 78.233))) * 43758.5453); }
vec4 onScreen(vec2 at, float depth) { return vec4(at / view * vec2(2., -2.) + vec2(-1., 1.), depth, 1.); }
`;

/** Grains that blow away from one side to the other, or (burst) drops that fly out from the middle. */
const grains = [`${shared}
uniform ivec2 grid;
uniform float grain, burst;
out vec2 place;
out float ink;
void main() {
  vec2 cell = (vec2(gl_VertexID % grid.x, gl_VertexID / grid.x) + .5) / vec2(grid);
  float a = chance(cell), b = chance(cell.yx + 3.1), c = chance(cell + 7.7);
  vec2 at = box.xy + cell * box.zw;
  float life, left;
  if (burst > 0.) {
    life = time / (.4 + .35 * a);
    left = 1. - min(life, 1.);
    vec2 to = normalize((cell - .5) * vec2(box.z * .3, box.w) + (vec2(b, c) - .5) * 44. + .001);
    at += to * (18. + 96. * b) * (1. - left * left * left) + vec2(0., 110. * life * life * c);
  } else {
    float side = way > 0. ? cell.x : 1. - cell.x;
    life = (time - side * .5 - c * .13) / (.5 + .45 * a);
    left = 1. - clamp(life, 0., 1.);
    at += vec2(way * (14. + 66. * a), 16. * c - 58. * b) * (1. - left * left);
    at += vec2(sin(life * 5. + a * 6.3), cos(life * 4. + b * 6.3)) * (3. + 8. * c) * life;
  }
  place = cell;
  ink = life <= 0. || life >= 1. ? 0. : min(1., left * 1.6);
  gl_PointSize = max(1., grain * scale * (burst > 0. ? .4 + left : .35 + .75 * left));
  gl_Position = ink > 0. ? onScreen(at, 0.) : vec4(2., 2., 0., 1.);
}`, `#version 300 es
precision mediump float;
uniform sampler2D skin;
in vec2 place;
in float ink;
out vec4 color;
void main() {
  vec2 off = gl_PointCoord - .5;
  if (dot(off, off) > .25) discard;
  color = texture(skin, place) * ink;
}`] as const;

/** Splinters: cracks run out from where it was hit, then each piece turns and falls. */
const splinters = [`${shared}
layout(location = 0) in vec2 spot;
layout(location = 1) in vec2 heart;
layout(location = 2) in vec4 luck;
uniform vec2 hit;
out vec2 place;
out float rim, glint, ink, crack;
void main() {
  vec2 size = box.zw;
  float away = length((heart - hit) * size);
  float t = max(0., time - .13 - away * .0007);
  vec3 axis = normalize(luck.xyz - .5);
  float turn = t * (2.5 + 8. * luck.x), s = sin(turn), k = cos(turn);
  vec3 flat3 = vec3((spot - heart) * size, 0.);
  vec3 part = flat3 * k + cross(axis, flat3) * s + axis * dot(axis, flat3) * (1. - k);
  vec2 push = ((heart - hit) * size * 1.5 + (luck.xy - .5) * 90.) * t + vec2(0., (620. * t - 70. * luck.z) * t);
  place = spot;
  rim = luck.w;
  crack = smoothstep(0., .06, time - away * .0005);
  glint = abs(k + (1. - k) * axis.z * axis.z);
  ink = 1. - smoothstep(.42, .78, t);
  gl_Position = onScreen(box.xy + heart * size + part.xy * (1. + part.z * .003) + push, 0.);
}`, `#version 300 es
precision mediump float;
uniform sampler2D skin;
in vec2 place;
in float rim, glint, ink, crack;
out vec4 color;
void main() {
  vec4 c = texture(skin, place);
  float edge = (1. - smoothstep(0., fwidth(rim) * 1.6, rim)) * crack;
  c.rgb *= .7 + .34 * glint;
  c.rgb += c.a * (edge * .6 + pow(max(0., 1. - abs(glint - .72) * 5.), 2.) * .3);
  color = vec4(min(c.rgb, vec3(c.a)), c.a) * ink;
}`] as const;

/** A sheet that is scrunched into a ball and thrown. The folds are lit, so it looks like paper. */
const paper = [`${shared}
uniform ivec2 grid;
out vec2 place;
out vec3 world;
out float ink, worn;
void main() {
  int k = gl_VertexID % 6, cell = gl_VertexID / 6;
  vec2 id = vec2(cell % grid.x + (k == 1 || k == 3 || k == 4 ? 1 : 0), cell / grid.x + (k == 2 || k >= 4 ? 1 : 0));
  vec2 uv = id / vec2(grid);
  vec3 r = vec3(chance(id), chance(id.yx + 5.3), chance(id + 9.1)) - .5;
  vec3 sheet = vec3((uv - .5) * box.zw, 0.);
  vec3 folded = vec3(sheet.xy * vec2(.58, .82) + r.xy * 18., r.z * 54.);
  float around = (uv.x - .5) * 6.2832, up = (uv.y - .5) * 3.1416;
  vec3 ball = vec3(cos(up) * sin(around), sin(up), cos(up) * cos(around)) * clamp(min(box.z, box.w) * .55, 17., 44.) * (1. + r.x * .5);
  worn = smoothstep(0., .3, time);
  vec3 p = mix(mix(sheet, folded, worn), ball, smoothstep(.2, .55, time));
  float t = max(0., time - .52), a = t * 8. * way, b = t * 6.;
  p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
  p.yz = mat2(cos(b), sin(b), -sin(b), cos(b)) * p.yz;
  vec2 at = box.xy + box.zw * .5 + p.xy * (1. - .5 * t) + vec2(way * 300. * t, (760. * t - 210.) * t);
  place = uv;
  world = vec3(at, p.z);
  ink = 1. - smoothstep(.3, .52, t);
  gl_Position = onScreen(at, -p.z / 300.);
}`, `#version 300 es
precision highp float;
uniform sampler2D skin;
in vec2 place;
in vec3 world;
in float ink, worn;
out vec4 color;
void main() {
  vec4 c = texture(skin, place);
  if (c.a < .06) discard;
  vec3 n = normalize(cross(dFdx(world), dFdy(world)));
  if (n.z < 0.) n = -n;
  float light = .56 + .62 * max(0., dot(n, normalize(vec3(-.45, -.7, .8))));
  c.rgb *= mix(1., light, worn);
  c.rgb = mix(c.rgb, vec3(c.a) * light, worn * .16);
  color = c * ink;
}`] as const;

/** How long each one lasts, and when the bubble is gone so the gap can close; in seconds. */
const times = { dust: [1.35, 0.5], shatter: [1, 0.42], crumple: [1.05, 0.62], pop: [0.75, 0.08] } as const;
/** How far it reaches above and below the message, in pixels. */
const reach = { dust: [90, 50], shatter: [60, 420], crumple: [110, 220], pop: [140, 150] } as const;

type Stage = { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; made: Map<readonly [string, string], WebGLProgram> };
const spare: Stage[] = [];

function openStage(): Stage | null {
  const ready = spare.pop();
  if (ready && !ready.gl.isContextLost()) return ready;
  const canvas = document.createElement("canvas");
  canvas.className = "dust-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true });
  return gl && { canvas, gl, made: new Map() };
}

function programOf({ gl, made }: Stage, source: readonly [string, string]) {
  const kept = made.get(source);
  if (kept) return kept;
  const program = gl.createProgram();
  source.forEach((code, index) => {
    const shader = gl.createShader(index ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    if (!shader) return;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  });
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || t("The effect could not be prepared."));
  made.set(source, program);
  return program;
}

/** Splinters of much the same size, however long the message: where each corner is, the middle of its splinter, some luck, and how far from the rim. */
function cut(width: number, height: number) {
  const columns = Math.max(3, Math.min(16, Math.round(width / 26)));
  const lines = Math.max(2, Math.min(16, Math.round(height / 20)));
  const shake = (index: number, count: number) => index === 0 || index === count ? 0 : (Math.random() - 0.5) * 0.7;
  const points = Array.from({ length: lines + 1 }, (_, y) => Array.from({ length: columns + 1 }, (_, x) => [(x + shake(x, columns)) / columns, (y + shake(y, lines)) / lines]));
  const data: number[] = [];
  for (let y = 0; y < lines; y += 1) for (let x = 0; x < columns; x += 1) {
    const [one, two, three, four] = [points[y][x], points[y][x + 1], points[y + 1][x + 1], points[y + 1][x]];
    for (const corners of Math.random() < 0.5 ? [[one, two, three], [one, three, four]] : [[one, two, four], [two, three, four]]) {
      const heart = [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / 3);
      const luck = [Math.random(), Math.random(), Math.random()];
      corners.forEach((corner, at) => {
        for (const [point, rim] of [[heart, 1], [corner, 0], [corners[(at + 1) % 3], 0]] as const) data.push(point[0], point[1], heart[0], heart[1], ...luck, rim);
      });
    }
  }
  return new Float32Array(data);
}

/**
 * Plays an effect over the pieces. The answer comes when the messages themselves are gone and the gap can
 * close; the last grains are still in the air then. Null: this browser cannot draw it.
 */
export function play(effect: Effect, pieces: Piece[], onFirstFrame: () => void): Promise<void> | null {
  const stage = openStage();
  if (!stage) return null;
  const { canvas, gl } = stage;
  const scale = Math.min(isSlow() ? 1.25 : 2, window.devicePixelRatio || 1);
  const top = Math.max(0, Math.min(...pieces.map(({ box }) => box.top)) - reach[effect][0]);
  const bottom = Math.min(window.innerHeight, Math.max(...pieces.map(({ box }) => box.bottom)) + reach[effect][1]);
  const view = [window.innerWidth, Math.max(1, bottom - top)];
  canvas.width = Math.round(view[0] * scale);
  canvas.height = Math.round(view[1] * scale);
  Object.assign(canvas.style, { top: `${top}px`, width: `${view[0]}px`, height: `${view[1]}px` });

  const source = effect === "shatter" ? splinters : effect === "crumple" ? paper : grains;
  let program: WebGLProgram;
  try {
    program = programOf(stage, source);
  } catch {
    return null;
  }
  const place = (name: string) => gl.getUniformLocation(program, name);
  const spots = Object.fromEntries(["box", "view", "time", "scale", "seed", "way", "grid", "grain", "burst", "hit"].map((name) => [name, place(name)]));
  const textures: WebGLTexture[] = [];
  const buffers: WebGLBuffer[] = [];
  const budget = (isSlow() ? 7000 : 24_000) / pieces.length;

  const parts = pieces.map(({ bubble, box, way }) => {
    const texture = gl.createTexture();
    textures.push(texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const detail = Math.min(scale, 1400 / Math.max(box.width, box.height));
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snapshot(bubble, detail)); }
    catch { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snapshot(bubble, detail, false)); }
    for (const [name, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    const { width, height } = box;
    const hit: [number, number] = [0.3 + Math.random() * 0.4, 0.3 + Math.random() * 0.4];
    let grid = [1, 1];
    let grain = 1;
    let count = 0;
    let buffer: WebGLBuffer | null = null;
    if (effect === "shatter") {
      const data = cut(width, height);
      buffer = gl.createBuffer();
      buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      count = data.length / 8;
    } else if (effect === "crumple") {
      grid = [Math.max(6, Math.min(22, Math.round(width / 14))), Math.max(4, Math.min(22, Math.round(height / 12)))];
      count = grid[0] * grid[1] * 6;
    } else {
      grain = Math.max(effect === "pop" ? 3.2 : 1.4, Math.sqrt(width * height / budget));
      grid = [Math.max(1, Math.round(width / grain)), Math.max(1, Math.round(height / grain))];
      count = grid[0] * grid[1];
    }
    return { texture, buffer, box: [box.left, box.top - top, width, height], way, seed: Math.random() * 9, hit, grid, grain: grain * (effect === "pop" ? 1.5 : 1.25), count };
  });

  const [seconds, gone] = times[effect];
  let start = 0;
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    canvas.remove();
    textures.forEach((texture) => gl.deleteTexture(texture));
    buffers.forEach((buffer) => gl.deleteBuffer(buffer));
    if (!gl.isContextLost() && spare.length < 2) spare.push(stage);
  };
  const frame = (now: number) => {
    start ||= now;
    const time = (now - start) / 1000;
    if (time >= seconds || gl.isContextLost()) return close();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (effect === "crumple") gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.uniform2f(spots.view, view[0], view[1]);
    gl.uniform1f(spots.time, time);
    gl.uniform1f(spots.scale, scale);
    gl.uniform1f(spots.burst, effect === "pop" ? 1 : 0);
    for (const part of parts) {
      gl.bindTexture(gl.TEXTURE_2D, part.texture);
      gl.uniform4f(spots.box, part.box[0], part.box[1], part.box[2], part.box[3]);
      gl.uniform1f(spots.seed, part.seed);
      gl.uniform1f(spots.way, part.way);
      gl.uniform1f(spots.grain, part.grain);
      gl.uniform2i(spots.grid, part.grid[0], part.grid[1]);
      gl.uniform2f(spots.hit, part.hit[0], part.hit[1]);
      if (part.buffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, part.buffer);
        [2, 2, 4].forEach((size, index) => {
          gl.enableVertexAttribArray(index);
          gl.vertexAttribPointer(index, size, gl.FLOAT, false, 32, index * 8);
        });
      } else [0, 1, 2].forEach((index) => gl.disableVertexAttribArray(index));
      gl.drawArrays(source === grains ? gl.POINTS : gl.TRIANGLES, 0, part.count);
    }
    if (now === start) onFirstFrame();
    requestAnimationFrame(frame);
  };
  document.body.append(canvas);
  requestAnimationFrame(frame);
  // Counted by the clock as well, because a hidden tab stops drawing.
  window.setTimeout(close, seconds * 1000 + 1500);
  return new Promise((resolve) => window.setTimeout(resolve, gone * 1000 + 40));
}
