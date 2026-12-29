// The wallpaper studio: a pattern, on or off, over one to four colours. A small chat shows the result at once.
import { useState, type CSSProperties } from "react";
import { t } from "../../i18n";
import { patterns, mixId, readMix, type Mix } from "../../data/wallpapers";
import { themeById, themeVariables } from "../../theme/themes";
import { ChatWall } from "../Chats/ChatWall";
import { Sheet } from "../Chats/Dialogs";
import { ColorPicker } from "../Form/ColorPicker";
import { Icon } from "../Icon";
import type { Backdrop } from "./WallpaperGallery";
import type { ChatWallpaperTheme } from "../../types";

const maxColours = 4;
const firstPattern = "doodle";

/** Where the studio starts: the wallpaper being worn, when it was made here or is one colour; otherwise a colour of the theme. */
function startFrom(id: string, themeId: string, night: boolean): Mix {
  const mix = readMix(id);
  if (mix) return mix;
  if (id.startsWith("hex-")) return { pattern: "plain", angle: 135, colours: [`#${id.slice(4)}`] };
  const side = night ? themeById(themeId).night : themeById(themeId).day;
  return { pattern: "plain", angle: 135, colours: [/^#[0-9a-f]{6}$/i.test(side.accent) ? side.accent.toLowerCase() : "#2f86e6"] };
}

export function WallpaperStudio({ backdrop, themeId, night, viewerId, onApply, onClose }: {
  backdrop: Backdrop;
  themeId: string;
  night: boolean;
  viewerId: string;
  onApply: (id: ChatWallpaperTheme) => void;
  onClose: () => void;
}) {
  const [first] = useState(() => startFrom(backdrop.id, themeId, night));
  const [pattern, setPattern] = useState(first.pattern);
  /** The pattern to bring back when Pattern is switched on again. */
  const [lastPattern, setLastPattern] = useState(first.pattern === "plain" ? firstPattern : first.pattern);
  const [angle, setAngle] = useState(first.angle);
  const [colours, setColours] = useState(first.colours);
  const [at, setAt] = useState(0);
  const [panel, setPanel] = useState<"colours" | "patterns">("colours");
  const [step, setStep] = useState(0);
  const chosen = Math.min(at, colours.length - 1);
  const id = mixId({ pattern, angle, colours });
  const patternOn = pattern !== "plain";
  const change = (next: string[]) => { setColours(next); setStep((value) => value + 1); };
  const reset = () => { setPattern(first.pattern); setAngle(first.angle); setColours(first.colours); setAt(0); setStep(0); };
  const togglePattern = () => {
    if (patternOn) { setLastPattern(pattern); setPattern("plain"); setPanel("colours"); return; }
    setPattern(lastPattern);
    setPanel("patterns");
  };
  return <Sheet title={t("Wallpaper")} className="wall-studio" onClose={onClose}>
    <button type="button" className="look-preview skin studio-preview" style={themeVariables(themeById(themeId), night) as CSSProperties} aria-label={t("Preview. Tap to see the colours move")} onClick={() => setStep((value) => value + 1)}>
      <ChatWall id={id} themeId={themeId} night={night} viewerId={viewerId} blur={backdrop.blur} motion={backdrop.motion} step={step} />
      <span className="is-theirs">{t("How does this look?")}</span><span className="is-mine">{t("Beautiful 😍")}</span>
    </button>
    <div className="studio-chips" role="toolbar" aria-label={t("Wallpaper tools")}>
      <button type="button" aria-pressed={patternOn} onClick={togglePattern}><Icon name="wallpaper" size={18} />{t("Pattern")}</button>
      <button type="button" className="is-icon" aria-label={t("Reset")} title={t("Reset")} onClick={reset}><Icon name="refresh" size={18} /></button>
      <button type="button" aria-pressed={panel === "colours"} onClick={() => setPanel("colours")}><Icon name="palette" size={18} />{t("Colors")}</button>
    </div>
    {panel === "patterns" && <div className="wall-row studio-patterns" role="group" aria-label={t("Patterns")}>
      {patterns.map((option) => {
        const name = option.id.replace("pattern-", "");
        return <button type="button" className="wall-tile" key={option.id} aria-label={t(option.label)} aria-pressed={pattern === name} onClick={() => { setPattern(name); setLastPattern(name); }}>
          <i style={{ background: "var(--wall)" }}><b className="wall-pattern" style={{ maskImage: option.mask, WebkitMaskImage: option.mask, maskSize: `${option.size * 0.6}px`, WebkitMaskSize: `${option.size * 0.6}px` }} /></i><small>{t(option.label)}</small>
        </button>;
      })}
    </div>}
    {panel === "colours" && <div className="studio-colours">
      <div className="studio-stops" role="group" aria-label={t("Wallpaper colours")}>
        {colours.map((colour, index) => <button type="button" key={index} aria-label={t("Colour {number}", { number: index + 1 })} aria-pressed={chosen === index} style={{ background: colour }} onClick={() => setAt(index)} />)}
        <button type="button" className="is-tool" aria-label={t("Add colour")} disabled={colours.length >= maxColours} onClick={() => { change([...colours, colours[colours.length - 1]]); setAt(colours.length); }}><Icon name="plus" size={18} /></button>
        <button type="button" className="is-tool" aria-label={t("Remove colour")} disabled={colours.length <= 1} onClick={() => { change(colours.filter((_, index) => index !== chosen)); setAt(Math.max(0, chosen - 1)); }}><Icon name="close" size={18} /></button>
        {colours.length > 1 && <button type="button" className="is-tool" aria-label={t("Turn the colours")} title={t("Turn the colours")} onClick={() => setAngle((value) => (value + 45) % 360)}><Icon name="refresh" size={18} /></button>}
      </div>
      <ColorPicker label={t("Wallpaper colour")} value={colours[chosen]} onChange={(hex) => change(colours.map((colour, index) => index === chosen ? hex : colour))} />
    </div>}
    <div className="tg-sheet-actions"><button type="button" onClick={onClose}>{t("Cancel")}</button><button type="button" className="is-primary" onClick={() => onApply(id)}>{t("Apply")}</button></div>
  </Sheet>;
}
