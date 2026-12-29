import { useEffect, useState, type PointerEvent } from "react";
import { t } from "../../i18n";
import { cleanHex, fromHsv, toHsv } from "../../theme/own";

const ready = ["#e5383b", "#f3722c", "#f9a826", "#7cb518", "#2a9d5f", "#0f9aa9", "#2f86e6", "#4361ee", "#7b4fe0", "#b5179e", "#e0447c", "#6d5a4e"];

/** Any colour: ready ones, a square and a slider to fine-tune, or its code. */
export function ColorPicker({ value, label, onChange }: { value: string; label: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [code, setCode] = useState(value);
  useEffect(() => {
    setCode(value);
    // A grey has no hue of its own; the slider stays where it was.
    setHsv((current) => fromHsv(current) === value ? current : toHsv(value));
  }, [value]);
  const set = (next: [number, number, number]) => { setHsv(next); onChange(fromHsv(next)); };
  const clamp = (amount: number) => Math.max(0, Math.min(100, amount));
  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    set([hsv[0], clamp((event.clientX - box.left) / box.width * 100), clamp(100 - (event.clientY - box.top) / box.height * 100)]);
  };
  return <div className="colour-picker no-drag" role="group" aria-label={label}>
    <div className="theme-dots">{ready.map((hex) => <button type="button" key={hex} aria-label={hex} aria-pressed={value === hex} style={{ background: hex }} onClick={() => onChange(hex)} />)}</div>
    <div className="colour-square" role="slider" tabIndex={0} aria-label={t("Strength and brightness")} aria-valuetext={value} aria-valuenow={Math.round(hsv[1])} style={{ backgroundColor: `hsl(${hsv[0]} 100% 50%)` }}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event); }}
      onKeyDown={(event) => {
        const [x, y] = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[event.key] ?? [0, 0];
        if (!x && !y) return;
        event.preventDefault();
        set([hsv[0], clamp(hsv[1] + x), clamp(hsv[2] + y)]);
      }}><i style={{ left: `${hsv[1]}%`, top: `${100 - hsv[2]}%`, background: value }} /></div>
    <input className="colour-hue" type="range" min={0} max={360} value={Math.round(hsv[0])} aria-label={t("Colour")} onChange={(event) => set([Number(event.target.value), hsv[1], hsv[2]])} />
    <label className="colour-code"><i style={{ background: value }} /><span>{t("Colour code")}</span><input value={code} maxLength={7} spellCheck={false} autoCapitalize="none" aria-invalid={!cleanHex(code)} onChange={(event) => {
      setCode(event.target.value);
      const hex = cleanHex(event.target.value);
      if (hex && event.target.value.replace("#", "").length === 6) onChange(hex);
    }} onBlur={() => { const short = code.replace("#", "").length === 3 && cleanHex(code); if (short) onChange(short); else setCode(value); }} /></label>
  </div>;
}
