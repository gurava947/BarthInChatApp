import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { bases } from "../../theme/own";
import { isOwnTheme, ownBase, ownColour, ownFromKey, ownKey, ownThemeId, themeById, themes, themeVariables, type Theme, type ThemeId } from "../../theme/themes";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { getPrefs, setPrefs, tryTheme, usePrefs, type GlassPart, type Prefs } from "../../utils/prefs";
import { ColorPicker } from "../Form/ColorPicker";
import { Icon } from "../Icon";
import { t } from "../../i18n";
import { LookPreview } from "./WallpaperGallery";

/** A theme shown as a small chat in its own colours. */
export function ThemeCard({ theme, night, selected, label = theme.label, onPick }: { theme: Theme; night: boolean; selected: boolean; label?: string; onPick: () => void }) {
  return <button type="button" className="theme-card" aria-pressed={selected} onClick={onPick}>
    <span className="theme-mini" style={themeVariables(theme, night) as CSSProperties} aria-hidden="true">
      <i className="mini-bar"><b /><u /></i>
      <i className="mini-wall" data-live={theme.live}><b className="is-theirs">{t("Hi there 👋")}</b><b className="is-mine">{t("Looks nice!")}</b><b className="is-theirs">😍</b></i>
      <i className="mini-field"><b /><u /></i>
      {theme.live && <em>{t("Live")}</em>}
    </span>
    <small>{label.split(" · ").map((part) => t(part)).join(" · ")}</small>
  </button>;
}

/** Cancel, Normal and Apply, shown under the themes. */
export function ThemeBar({ changed, normal, busy = false, onCancel, onNormal, onApply }: { changed: boolean; normal: boolean; busy?: boolean; onCancel: () => void; onNormal: () => void; onApply: () => void }) {
  return <div className={`theme-bar${changed ? " is-changed" : ""}`}>
    <button type="button" disabled={!changed || busy} onClick={onCancel}>{t("Cancel")}</button>
    <button type="button" disabled={normal || busy} onClick={onNormal}>{t("Normal")}</button>
    <button type="button" className="is-main" disabled={!changed || busy} onClick={onApply}>{busy ? t("Saving…") : t("Apply")}</button>
  </div>;
}

/** A link that shows the theme to whoever opens it, with a button to wear it. */
async function shareTheme(id: ThemeId) {
  const url = `${window.location.origin}/?theme=${id}`;
  try {
    if (navigator.share) { await navigator.share({ title: t("My INChat theme"), url }); return ""; }
    await navigator.clipboard.writeText(url);
    return t("Link copied.");
  } catch (cause) {
    return cause instanceof DOMException && cause.name === "AbortError" ? "" : t("Copy this link: {url}", { url });
  }
}

/** The quick colours under "Your own"; the colour picker has every other one. */
const accents = ["#e0447c", "#e0793c", "#e0b02a", "#3f9e55", "#1fa3a3", "#2f86e6", "#6a5be0", "#a14be0"];

/** Themes made from one's own colours, on one of four base looks. The last few stay in the list. */
export function OwnThemes({ night, chosen, onPick }: { night: boolean; chosen: ThemeId | ""; onPick: (id: ThemeId) => void }) {
  const { ownThemes } = usePrefs();
  const [note, setNote] = useState("");
  const colour = chosen ? ownColour(chosen) : "";
  const base = chosen ? ownBase(chosen) : "day";
  const key = chosen ? ownKey(chosen) : "";
  const kept = ownThemes.includes(key);
  const listed = key && !kept ? [key, ...ownThemes] : ownThemes;
  const keep = () => { setPrefs({ ownThemes: [key, ...ownThemes].slice(0, 8) }); setNote(t("Saved to your themes.")); };
  const pick = (id: ThemeId) => { setNote(""); onPick(id); };
  return <div className="own-themes">
    <span className="settings-label">{t("Your own")}</span>
    <div className="theme-grid" role="group" aria-label={t("Your own themes")}>
      <button type="button" className="theme-card own-add" aria-expanded={Boolean(chosen)} onClick={() => onPick(chosen || (ownThemes[0] ? ownFromKey(ownThemes[0]) : ownThemeId("#e0447c")))}><span className="theme-mini" aria-hidden="true"><Icon name="dropper" size={30} /></span><small>{t("Pick a colour")}</small></button>
      {listed.map((entry) => <ThemeCard key={entry} theme={themeById(ownFromKey(entry))} night={night} selected={key === entry} onPick={() => onPick(ownFromKey(entry))} />)}
    </div>
    {chosen && <>
      <span className="settings-label">{t("Base look")}</span>
      <div className="theme-grid base-looks" role="group" aria-label={t("Base look")}>
        {bases.map((option) => <ThemeCard key={option.id} theme={themeById(ownThemeId(colour, option.id))} night={night} label={option.label} selected={base === option.id} onPick={() => pick(ownThemeId(colour, option.id))} />)}
      </div>
      <div className="accent-row" role="group" aria-label={t("Accent colours")}>
        {accents.map((hex, index) => <button type="button" key={hex} aria-label={t("Accent colour {number}", { number: index + 1 })} aria-pressed={colour === hex} style={{ background: hex }} onClick={() => pick(ownThemeId(hex, base))} />)}
      </div>
      <ColorPicker label={t("Theme colour")} value={colour} onChange={(hex) => pick(ownThemeId(hex, base))} />
      <div className="theme-actions">
        {kept ? <button type="button" onClick={() => { setPrefs({ ownThemes: ownThemes.filter((entry) => entry !== key) }); setNote(t("Removed from your themes.")); }}><Icon name="delete" size={18} />{t("Remove")}</button> : <button type="button" onClick={keep}><Icon name="bookmark" size={18} />{t("Save")}</button>}
        <button type="button" className="is-main" onClick={() => void shareTheme(chosen).then(setNote)}><Icon name="share" size={18} />{t("Share theme")}</button>
      </div>
      {note && <p className="settings-hint" role="status">{note}</p>}
    </>}
  </div>;
}

/** Someone shared their theme. */
export function ThemeOffer({ id, night, onClose }: { id: ThemeId; night: boolean; onClose: () => void }) {
  return <Sheet title={t("Theme")} onClose={onClose}><div className="theme-offer">
    <ThemeCard theme={themeById(id)} night={night} selected={false} onPick={() => undefined} />
    <button type="button" className="primary-button" onClick={() => {
      const { ownThemes } = getPrefs();
      setPrefs({ colorTheme: id, ...(isOwnTheme(id) && !ownThemes.includes(ownKey(id)) ? { ownThemes: [ownKey(id), ...ownThemes].slice(0, 8) } : {}) });
      onClose();
    }}>{t("Use this theme")}</button>
  </div></Sheet>;
}

/** The theme of the whole app. A tap shows it everywhere at once; Apply keeps it. */
export function ThemeSettings({ darkMode, userId }: { darkMode: boolean; userId: string }) {
  const { colorTheme, wallpaper, wallpaperBlur, wallpaperMotion } = usePrefs();
  const [choice, setChoice] = useState<ThemeId>(colorTheme);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  useEffect(() => { setChoice(colorTheme); }, [colorTheme]);
  useEffect(() => () => tryTheme(null), []);
  const pick = (id: ThemeId) => {
    setNote("");
    setChoice(id);
    tryTheme(id === colorTheme ? null : id);
  };
  return <div className="theme-settings">
    <div className="theme-grid" role="group" aria-label={t("Theme")}>{themes.map((theme) => <ThemeCard key={theme.id} theme={theme} night={darkMode} selected={choice === theme.id} onPick={() => pick(theme.id)} />)}</div>
    <LookPreview themeId={choice} night={darkMode} viewerId={userId} backdrop={{ id: wallpaper, blur: wallpaperBlur, motion: wallpaperMotion }} />
    {!isOwnTheme(choice) && <>
      <div className="theme-actions" role="group" aria-label={t("This theme")}>
        <button type="button" onClick={() => pick(ownThemeId(themeById(choice).day.accent))}><Icon name="palette" size={18} />{t("Edit colours")}</button>
        <button type="button" className="is-main" onClick={() => void shareTheme(choice).then(setNote)}><Icon name="share" size={18} />{t("Share theme")}</button>
      </div>
      {note && <p className="settings-hint" role="status">{note}</p>}
    </>}
    <OwnThemes night={darkMode} chosen={isOwnTheme(choice) ? choice : ""} onPick={pick} />
    <ThemeBar changed={choice !== colorTheme} normal={colorTheme === "normal" && choice === "normal"} onCancel={() => pick(colorTheme)} onNormal={() => setAsking(true)} onApply={() => setPrefs({ colorTheme: choice })} />
    {asking && <ConfirmSheet title={t("Reset theme")} message={t("Go back to the Normal theme? The themes you saved stay in the list.")} action={t("Reset")} icon="refresh" danger={false} onConfirm={() => { tryTheme(null); setChoice("normal"); setPrefs({ colorTheme: "normal" }); }} onClose={() => setAsking(false)} />}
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
    <span>{t(label)}</span><button type="button" className={`toggle${checked ? " checked" : ""}`} role="switch" aria-checked={checked} aria-label={t(label)} onClick={toggle}><span /></button>
  </div>;
  return <div className="style-settings">
    <span className="settings-label">{t("Style")}</span>
    <div className="style-cards" role="group" aria-label={t("Style")}>{surfaces.map(({ id, label, sets }) => <button type="button" className="style-card" key={id} aria-pressed={prefs.surface === id} onClick={() => setPrefs({ surface: id, ...sets })}>
      <span className={`style-mini is-${id}`} aria-hidden="true"><i /><i /><i /><b /><u /></span><small>{t(label)}</small>
    </button>)}</div>
    {prefs.surface !== "normal" && <>
      <label className="settings-label">{t("Blur · {value}", { value: prefs.glassBlur })}<input type="range" min={0} max={40} value={prefs.glassBlur} onChange={(event) => setPrefs({ glassBlur: Number(event.target.value) })} /></label>
      <label className="settings-label">{t("Transparency · {percent}%", { percent: Math.round(prefs.glassClear * 100) })}<input type="range" min={0} max={0.9} step={0.05} value={prefs.glassClear} onChange={(event) => setPrefs({ glassClear: Number(event.target.value) })} /></label>
      {(Object.keys(glassNames) as GlassPart[]).map((id) => row(glassNames[id], prefs.glassOn.includes(id), () => part(id)))}
    </>}
    {row("High contrast", prefs.highContrast, () => setPrefs({ highContrast: !prefs.highContrast }))}
    {row("Floating bottom bar", prefs.floatBar, () => setPrefs({ floatBar: !prefs.floatBar }))}
    <span className="settings-label">{t("Icons")}</span>
    <div className="icon-cards" role="group" aria-label={t("Icons")}>{iconStyles.map(({ id, label }) => <button type="button" key={id} aria-pressed={prefs.iconStyle === id} data-icons={id} onClick={() => setPrefs({ iconStyle: id })}><span aria-hidden="true"><Icon name="heart" size={22} /><Icon name="chat" size={22} /><Icon name="bell" size={22} /></span><small>{t(label)}</small></button>)}</div>
  </div>;
}
