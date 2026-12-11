import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { themes, themeVariables, type Theme, type ThemeId } from "../../theme/themes";
import { setPrefs, tryTheme, usePrefs, type GlassPart, type Prefs } from "../../utils/prefs";
import { Icon } from "../Icon";

/** A theme shown as a small chat in its own colours. */
export function ThemeCard({ theme, night, selected, label = theme.label, onPick }: { theme: Theme; night: boolean; selected: boolean; label?: string; onPick: () => void }) {
  return <button type="button" className="theme-card" aria-pressed={selected} onClick={onPick}>
    <span className="theme-mini" style={themeVariables(theme, night) as CSSProperties} aria-hidden="true">
      <i className="mini-bar"><b /><u /></i>
      <i className="mini-wall" data-live={theme.live}><b className="is-theirs">Hi there 👋</b><b className="is-mine">Looks nice!</b><b className="is-theirs">😍</b></i>
      <i className="mini-field"><b /><u /></i>
      {theme.live && <em>Live</em>}
    </span>
    <small>{label}</small>
  </button>;
}

/** Cancel, Normal and Apply, shown under the themes. */
export function ThemeBar({ changed, normal, busy = false, onCancel, onNormal, onApply }: { changed: boolean; normal: boolean; busy?: boolean; onCancel: () => void; onNormal: () => void; onApply: () => void }) {
  return <div className={`theme-bar${changed ? " is-changed" : ""}`}>
    <button type="button" disabled={!changed || busy} onClick={onCancel}>Cancel</button>
    <button type="button" disabled={normal || busy} onClick={onNormal}>Normal</button>
    <button type="button" className="is-main" aria-busy={busy} disabled={!changed || busy} onClick={onApply}>{busy ? "Saving…" : "Apply"}</button>
  </div>;
}

/** The theme of the whole app. A tap shows it everywhere at once; Apply keeps it. */
export function ThemeSettings({ darkMode }: { darkMode: boolean }) {
  const { colorTheme } = usePrefs();
  const [choice, setChoice] = useState<ThemeId>(colorTheme);
  useEffect(() => { setChoice(colorTheme); }, [colorTheme]);
  useEffect(() => () => tryTheme(null), []);
  const pick = (id: ThemeId) => {
    setChoice(id);
    tryTheme(id === colorTheme ? null : id);
  };
  return <div className="theme-settings">
    <div className="theme-grid" role="group" aria-label="Theme">{themes.map((theme) => <ThemeCard key={theme.id} theme={theme} night={darkMode} selected={choice === theme.id} onPick={() => pick(theme.id)} />)}</div>
    <ThemeBar changed={choice !== colorTheme} normal={colorTheme === "normal" && choice === "normal"} onCancel={() => pick(colorTheme)} onNormal={() => { tryTheme(null); setChoice("normal"); setPrefs({ colorTheme: "normal" }); }} onApply={() => setPrefs({ colorTheme: choice })} />
  </div>;
}

/** Each style and what choosing it sets. The sliders can change it afterwards. */
const surfaces: { id: Prefs["surface"]; label: string; sets: Partial<Prefs> }[] = [
  { id: "normal", label: "Normal", sets: { floatBar: false } },
  { id: "glass", label: "Glass", sets: { floatBar: true, glassBlur: 20, glassClear: 0.45 } },
  { id: "liquid", label: "Liquid glass", sets: { floatBar: true, glassBlur: 10, glassClear: 0.7 } },
];
const iconStyles: { id: Prefs["iconStyle"]; label: string }[] = [{ id: "outline", label: "Outline" }, { id: "bold", label: "Bold" }, { id: "filled", label: "Filled" }];
const glassNames: Record<GlassPart, string> = { bars: "Top and bottom bars", menus: "Menus and dialogs", box: "Message box" };

/** Normal or glass, how much of it, and where; the bottom bar; the icons. */
export function StyleSettings() {
  const prefs = usePrefs();
  const part = (id: GlassPart) => setPrefs({ glassOn: prefs.glassOn.includes(id) ? prefs.glassOn.filter((item) => item !== id) : [...prefs.glassOn, id] });
  const row = (label: string, checked: boolean, toggle: () => void) => <div className="so-setting" key={label}>
    <span>{label}</span><button type="button" className={`toggle${checked ? " checked" : ""}`} role="switch" aria-checked={checked} aria-label={label} onClick={toggle}><span /></button>
  </div>;
  return <div className="style-settings">
    <span className="settings-label">Style</span>
    <div className="style-cards" role="group" aria-label="Style">{surfaces.map(({ id, label, sets }) => <button type="button" className="style-card" key={id} aria-pressed={prefs.surface === id} onClick={() => setPrefs({ surface: id, ...sets })}>
      <span className={`style-mini is-${id}`} aria-hidden="true"><i /><i /><i /><b /><u /></span><small>{label}</small>
    </button>)}</div>
    {prefs.surface !== "normal" && <>
      <label className="settings-label">Blur · {prefs.glassBlur}<input type="range" min={0} max={40} value={prefs.glassBlur} onChange={(event) => setPrefs({ glassBlur: Number(event.target.value) })} /></label>
      <label className="settings-label">Transparency · {Math.round(prefs.glassClear * 100)}%<input type="range" min={0} max={0.9} step={0.05} value={prefs.glassClear} onChange={(event) => setPrefs({ glassClear: Number(event.target.value) })} /></label>
      {(Object.keys(glassNames) as GlassPart[]).map((id) => row(glassNames[id], prefs.glassOn.includes(id), () => part(id)))}
    </>}
    {row("Floating bottom bar", prefs.floatBar, () => setPrefs({ floatBar: !prefs.floatBar }))}
    <span className="settings-label">Icons</span>
    <div className="icon-cards" role="group" aria-label="Icons">{iconStyles.map(({ id, label }) => <button type="button" key={id} aria-pressed={prefs.iconStyle === id} data-icons={id} onClick={() => setPrefs({ iconStyle: id })}><span aria-hidden="true"><Icon name="heart" size={22} /><Icon name="chat" size={22} /><Icon name="bell" size={22} /></span><small>{label}</small></button>)}</div>
  </div>;
}
