import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { t } from "../../../i18n";
import { Icon } from "../../Icon";
import { ShareIcon } from "./ShareIcons";

export const photoFilters = [
  ["Original", ""],
  ["Vivid", "saturate(1.45) contrast(1.06)"],
  ["Warm", "sepia(.28) saturate(1.3) brightness(1.04)"],
  ["Cool", "hue-rotate(-12deg) saturate(1.1) brightness(1.04)"],
  ["Mono", "grayscale(1) contrast(1.12)"],
  ["Faded", "contrast(.86) brightness(1.1) saturate(.8)"],
  ["Film", "sepia(.4) contrast(1.1) brightness(.96)"],
] as const;
export const filtersWork = "filter" in CanvasRenderingContext2D.prototype;

const colours = ["#ffffff", "#111111", "#ff3b4e", "#ff9f0a", "#ffd60a", "#2fce7a", "#2d9cf0", "#8b5cf6", "#ff5fa2"];
const shapes = [["Free", 0], ["1:1", 1], ["4:5", 0.8], ["16:9", 16 / 9]] as const;
const longest = 2400;
type Tool = "crop" | "draw" | "text" | "filter";
type Box = { x: number; y: number; w: number; h: number };
type Words = { text: string; x: number; y: number; size: number; colour: string };

function copyOf(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Crop, turn, draw, write and filter one photo. */
export function PhotoEditor({ file, onDone, onCancel }: { file: File; onDone: (file: File) => void; onCancel: () => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [steps, setSteps] = useState<HTMLCanvasElement[]>([]);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>("crop");
  const [look, setLook] = useState("");
  const [colour, setColour] = useState(colours[2]);
  const [brush, setBrush] = useState(1);
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 1, h: 1 });
  const [shape, setShape] = useState(0);
  const [words, setWords] = useState<Words | null>(null);
  const [error, setError] = useState("");
  const now = steps[steps.length - 1];
  const stroke = useRef<{ x: number; y: number } | null>(null);
  const grab = useRef<{ what: string; x: number; y: number; box: Box; words: Words | null } | null>(null);

  useEffect(() => {
    let active = true;
    void createImageBitmap(file, { imageOrientation: "from-image" }).then((bitmap) => {
      if (!active) return;
      const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
      setSteps([copyOf(bitmap, bitmap.width * scale, bitmap.height * scale)]);
      bitmap.close();
    }).catch(() => setError(t("This photo cannot be edited.")));
    return () => { active = false; };
  }, [file]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const watcher = new ResizeObserver(() => setRoom({ w: stage.clientWidth, h: stage.clientHeight }));
    watcher.observe(stage);
    return () => watcher.disconnect();
  }, []);
  // The visible canvas always shows the newest step.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !now) return;
    canvas.width = now.width;
    canvas.height = now.height;
    canvas.getContext("2d")!.drawImage(now, 0, 0);
  }, [now]);

  const fit = now && room.w ? Math.min(room.w / now.width, room.h / now.height) : 0;
  const push = (canvas: HTMLCanvasElement) => setSteps((all) => [...all.slice(-9), canvas]);
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  const cropped = box.w < 0.995 || box.h < 0.995;
  const applyCrop = (from = now) => {
    if (!cropped) return from;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(box.w * from.width));
    canvas.height = Math.max(1, Math.round(box.h * from.height));
    canvas.getContext("2d")!.drawImage(from, box.x * from.width, box.y * from.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    setBox(whole);
    setShape(0);
    push(canvas);
    return canvas;
  };
  const writeWords = (from = now) => {
    if (!words?.text.trim()) { setWords(null); return from; }
    const canvas = copyOf(from, from.width, from.height);
    const ink = canvas.getContext("2d")!;
    const size = words.size * from.width;
    ink.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
    ink.textAlign = "center";
    ink.textBaseline = "middle";
    ink.lineJoin = "round";
    words.text.split("\n").forEach((line, index, lines) => {
      const y = words.y * from.height + (index - (lines.length - 1) / 2) * size * 1.2;
      ink.lineWidth = size * 0.12;
      ink.strokeStyle = words.colour === "#111111" ? "rgba(255,255,255,.75)" : "rgba(0,0,0,.45)";
      ink.strokeText(line, words.x * from.width, y);
      ink.fillStyle = words.colour;
      ink.fillText(line, words.x * from.width, y);
    });
    setWords(null);
    push(canvas);
    return canvas;
  };
  const choose = (next: Tool) => {
    if (tool === "crop" && next !== "crop") applyCrop();
    if (tool === "text" && next !== "text") writeWords();
    setTool(next);
    if (next === "text") setWords({ text: "", x: 0.5, y: 0.5, size: 0.08, colour });
  };
  const turn = () => {
    const base = applyCrop();
    const canvas = document.createElement("canvas");
    canvas.width = base.height;
    canvas.height = base.width;
    const ink = canvas.getContext("2d")!;
    ink.translate(0, base.width);
    ink.rotate(-Math.PI / 2);
    ink.drawImage(base, 0, 0);
    push(canvas);
  };
  const pickShape = (ratio: number) => {
    setShape(ratio);
    if (!ratio) return setBox(whole);
    const own = now.width / now.height;
    const w = own > ratio ? ratio / own : 1;
    const h = own > ratio ? 1 : own / ratio;
    setBox({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };
  const at = (event: ReactPointerEvent) => {
    const area = frameRef.current!.getBoundingClientRect();
    return { x: (event.clientX - area.left) / area.width, y: (event.clientY - area.top) / area.height };
  };
  const down = (event: ReactPointerEvent) => {
    if (!now) return;
    const spot = at(event);
    if (tool === "draw") {
      event.currentTarget.setPointerCapture(event.pointerId);
      stroke.current = spot;
      return;
    }
    const what = (event.target as HTMLElement).dataset.grab;
    if (!what) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current = { what, ...spot, box, words };
  };
  const move = (event: ReactPointerEvent) => {
    const spot = at(event);
    if (stroke.current && canvasRef.current) {
      const ink = canvasRef.current.getContext("2d")!;
      ink.strokeStyle = colour;
      ink.lineWidth = now.width * 0.008 * brush;
      ink.lineCap = "round";
      ink.beginPath();
      ink.moveTo(stroke.current.x * now.width, stroke.current.y * now.height);
      ink.lineTo(spot.x * now.width, spot.y * now.height);
      ink.stroke();
      stroke.current = spot;
      return;
    }
    const held = grab.current;
    if (!held) return;
    const dx = spot.x - held.x;
    const dy = spot.y - held.y;
    const keep = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
    if (held.what === "words" && held.words) return setWords((current) => current && { ...current, x: keep(held.words!.x + dx, 0, 1), y: keep(held.words!.y + dy, 0, 1) });
    const b = held.box;
    if (held.what === "all") return setBox({ ...b, x: keep(b.x + dx, 0, 1 - b.w), y: keep(b.y + dy, 0, 1 - b.h) });
    // The corner opposite the one being pulled stays where it is.
    const left = held.what.includes("l");
    const top = held.what.includes("t");
    let w = keep(b.w + (left ? -dx : dx), 0.12, left ? b.x + b.w : 1 - b.x);
    let h = keep(b.h + (top ? -dy : dy), 0.12, top ? b.y + b.h : 1 - b.y);
    if (shape) {
      const own = now.width / now.height;
      const most = Math.min(w, (top ? b.y + b.h : 1 - b.y) * shape / own);
      w = most;
      h = most * own / shape;
    }
    setBox({ x: left ? b.x + b.w - w : b.x, y: top ? b.y + b.h - h : b.y, w, h });
  };
  const up = () => {
    if (stroke.current && canvasRef.current) push(copyOf(canvasRef.current, now.width, now.height));
    stroke.current = null;
    grab.current = null;
  };
  const finish = () => {
    let canvas = tool === "crop" ? applyCrop() : tool === "text" ? writeWords() : now;
    if (look) {
      const toned = document.createElement("canvas");
      toned.width = canvas.width;
      toned.height = canvas.height;
      const ink = toned.getContext("2d")!;
      ink.filter = look;
      ink.drawImage(canvas, 0, 0);
      canvas = toned;
    }
    const png = file.type === "image/png";
    canvas.toBlob((blob) => {
      if (!blob) return setError(t("This photo could not be saved."));
      onDone(new File([blob], file.name.replace(/\.\w+$/, png ? ".png" : ".jpg"), { type: blob.type }));
    }, png ? "image/png" : "image/jpeg", 0.92);
  };

  return <div className="photo-editor">
    <header>
      <button type="button" className="round-button" aria-label={t("Cancel editing")} onClick={onCancel}><Icon name="close" /></button>
      <span />
      <button type="button" className="round-button" aria-label={t("Undo")} disabled={steps.length < 2} onClick={() => setSteps((all) => all.slice(0, -1))}><ShareIcon name="undo" /></button>
      <button type="button" className="pill-button" disabled={!now} onClick={finish}>{t("Done")}</button>
    </header>
    <div className="photo-editor-stage" ref={stageRef}>
      {error && <p role="alert">{error}</p>}
      <div ref={frameRef} className={`photo-editor-frame is-${tool}`} style={fit ? { width: now.width * fit, height: now.height * fit } : { visibility: "hidden" }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvasRef} style={{ filter: look || undefined }} />
        {tool === "crop" && <div className="crop-box" data-grab="all" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
          {["tl", "tr", "bl", "br"].map((corner) => <i key={corner} className={`is-${corner}`} data-grab={corner} />)}
        </div>}
        {tool === "text" && words && <span className="photo-words" data-grab="words" style={{ left: `${words.x * 100}%`, top: `${words.y * 100}%`, color: words.colour, fontSize: words.size * (now?.width ?? 0) * fit }}>{words.text || t("Type below")}</span>}
      </div>
    </div>
    <div className="photo-editor-options">
      {tool === "crop" && <><button type="button" onClick={turn}><ShareIcon name="rotate" size={18} /> {t("Turn")}</button>{shapes.map(([name, ratio]) => <button type="button" key={name} aria-pressed={shape === ratio} onClick={() => pickShape(ratio)}>{t(name)}</button>)}</>}
      {(tool === "draw" || tool === "text") && colours.map((item) => <button type="button" key={item} className="colour-dot" aria-label={t("Colour {item}", { item })} aria-pressed={colour === item} style={{ background: item }} onClick={() => { setColour(item); setWords((current) => current && { ...current, colour: item }); }} />)}
      {tool === "draw" && <button type="button" aria-label={t("Brush size")} onClick={() => setBrush((size) => size >= 3 ? 0.6 : size + 0.8)}><i className="brush-dot" style={{ scale: String(0.4 + brush * 0.3) }} /></button>}
      {tool === "text" && words && <>
        <button type="button" aria-label={t("Smaller")} onClick={() => setWords({ ...words, size: Math.max(0.03, words.size - 0.015) })}>A−</button>
        <button type="button" aria-label={t("Bigger")} onClick={() => setWords({ ...words, size: Math.min(0.25, words.size + 0.015) })}>A+</button>
        <textarea autoFocus rows={1} maxLength={120} placeholder={t("Write something")} aria-label={t("Text on the photo")} value={words.text} onChange={(event) => setWords({ ...words, text: event.target.value })} />
      </>}
      {tool === "text" && !words && <button type="button" onClick={() => setWords({ text: "", x: 0.5, y: 0.5, size: 0.08, colour })}>{t("Add text")}</button>}
      {tool === "filter" && photoFilters.map(([name, css]) => <button type="button" key={name} aria-pressed={look === css} onClick={() => setLook(css)}>{t(name)}</button>)}
    </div>
    <nav className="photo-editor-tools" aria-label={t("Edit photo")}>
      {([["crop", "Crop"], ["draw", "Draw"], ["text", "Text"], ["filter", "Filters"]] as const).filter(([id]) => id !== "filter" || filtersWork).map(([id, name]) => <button type="button" key={id} aria-pressed={tool === id} onClick={() => choose(id)}><ShareIcon name={id} />{t(name)}</button>)}
    </nav>
  </div>;
}
