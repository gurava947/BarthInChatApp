import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { themes, themeVariables, type Theme, type ThemeId } from "../../theme/themes";
import { setPrefs, tryTheme, usePrefs } from "../../utils/prefs";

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
