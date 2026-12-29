import { useRef, useState, type CSSProperties } from "react";
import { t } from "../../i18n";
import { gradients, patterns, readMix, scenes } from "../../data/wallpapers";
import { api, isSupabaseChatMode } from "../../services/api";
import { isOwnTheme, ownColour, themeById, themeVariables } from "../../theme/themes";
import { askForTilt, ChatWall } from "../Chats/ChatWall";
import { readyPhoto } from "../Chats/share/MediaReview";
import { ColorPicker } from "../Form/ColorPicker";
import { Icon } from "../Icon";
import { WallpaperStudio } from "./WallpaperStudio";
import type { ChatWallpaperTheme } from "../../types";

export type Backdrop = { id: ChatWallpaperTheme; blur: boolean; motion: boolean };

/** A small chat wearing the theme and wallpaper being chosen. A tap sends, so the colours can be seen moving. */
export function LookPreview({ themeId, night, viewerId, backdrop }: { themeId: string; night: boolean; viewerId: string; backdrop: Backdrop }) {
  const [step, setStep] = useState(0);
  return <button type="button" className="look-preview skin" style={themeVariables(themeById(themeId), night) as CSSProperties} aria-label={t("Preview. Tap to see the colours move")} onClick={() => setStep(step + 1)}>
    <ChatWall id={backdrop.id} themeId={themeId} night={night} viewerId={viewerId} blur={backdrop.blur} motion={backdrop.motion} step={step} />
    <span className="is-theirs">{t("How does this look?")}</span><span className="is-mine">{t("Beautiful 😍")}</span>
  </button>;
}

/** Every wallpaper: the theme's own, a photo, a colour, scenes, patterns and gradients. */
export function WallpaperGallery({ value, plainId, plainLabel, themeId, night, viewerId, onChange }: {
  value: Backdrop;
  /** What "no wallpaper" is called, here and to the server. */
  plainId: ChatWallpaperTheme;
  plainLabel: string;
  themeId: string;
  night: boolean;
  viewerId: string;
  onChange: (next: Backdrop) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [colouring, setColouring] = useState(value.id.startsWith("hex-"));
  const [studio, setStudio] = useState(false);
  const mixed = readMix(value.id);
  const colour = value.id.startsWith("hex-") ? `#${value.id.slice(4)}` : isOwnTheme(themeId) ? ownColour(themeId) : "#2f86e6";
  const pick = (id: ChatWallpaperTheme) => { setColouring(id.startsWith("hex-")); onChange({ ...value, id }); };
  const upload = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const ready = await readyPhoto(file, false);
      const media = await api.uploadMedia(viewerId, ready);
      pick(`photo-${media.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("The photo could not be used."));
    } finally {
      setBusy(false);
    }
  };
  const tile = (id: ChatWallpaperTheme, label: string, face: CSSProperties, child?: React.ReactNode) => <button type="button" className="wall-tile" key={id} aria-label={t(label)} title={t(label)} aria-pressed={value.id === id} onClick={() => pick(id)}><i style={face}>{child}</i><small>{t(label)}</small></button>;
  const photo = value.id.startsWith("photo-");
  return <div className="wall-gallery">
    <div className="wall-row" role="group" aria-label={t("Wallpaper")}>
      {tile(plainId, plainLabel, { background: "var(--wall)" })}
      {!isSupabaseChatMode && <button type="button" className="wall-tile" aria-pressed={photo} disabled={busy} onClick={() => input.current?.click()}><i style={photo ? { background: `url("/api/media/${encodeURIComponent(value.id.slice(6))}?userId=${encodeURIComponent(viewerId)}") center / cover` } : undefined}>{!photo && <Icon name="image" size={24} />}</i><small>{busy ? t("Uploading…") : t("Your photo")}</small></button>}
      <button type="button" className="wall-tile" aria-pressed={value.id.startsWith("hex-")} aria-expanded={colouring} onClick={() => { setColouring(!colouring); if (!colouring) onChange({ ...value, id: `hex-${colour.slice(1)}` }); }}><i className={value.id.startsWith("hex-") ? "" : "is-rainbow"} style={value.id.startsWith("hex-") ? { background: colour } : undefined}><Icon name="dropper" size={22} /></i><small>{t("Your colour")}</small></button>
      <button type="button" className="wall-tile" aria-label={t("Design your own")} aria-pressed={Boolean(mixed)} onClick={() => setStudio(true)}><i className={mixed ? "" : "is-rainbow"} style={mixed ? { background: mixed.colours.length > 1 ? `linear-gradient(${mixed.angle}deg, ${mixed.colours.join(", ")})` : mixed.colours[0] } : undefined}><Icon name="palette" size={22} /></i><small>{t("Design")}</small></button>
    </div>
    {studio && <WallpaperStudio backdrop={value} themeId={themeId} night={night} viewerId={viewerId} onApply={(id) => { pick(id); setStudio(false); }} onClose={() => setStudio(false)} />}
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
    {colouring && <ColorPicker label={t("Wallpaper colour")} value={colour} onChange={(hex) => onChange({ ...value, id: `hex-${hex.slice(1)}` })} />}
    {error && <p className="feed-error" role="alert">{error}</p>}
    <span className="settings-label">{t("Scenes")}</span>
    <div className="wall-row" role="group" aria-label={t("Scenes")}>{scenes.map((scene) => tile(scene.id, scene.label, { background: scene.background, backgroundSize: "cover", backgroundPosition: "center bottom" }))}</div>
    <span className="settings-label">{t("Patterns")}</span>
    <div className="wall-row" role="group" aria-label={t("Patterns")}>{patterns.map((pattern) => tile(pattern.id, pattern.label, { background: "var(--wall)" }, <b className="wall-pattern" style={{ maskImage: pattern.mask, WebkitMaskImage: pattern.mask, maskSize: `${pattern.size * 0.6}px`, WebkitMaskSize: `${pattern.size * 0.6}px` }} />))}</div>
    <span className="settings-label">{t("Gradients")}</span>
    <div className="wall-row" role="group" aria-label={t("Gradients")}>{gradients.map((option) => tile(option.id, option.label, { background: option.background }))}</div>
    <div className="wall-switches">
      {([["blur", "Blur", "Softens the wallpaper"], ["motion", "Motion", "Moves as the phone tilts"]] as const).map(([name, label, hint]) => <button type="button" key={name} role="switch" aria-checked={value[name]} onClick={() => { if (name === "motion" && !value.motion) askForTilt(); onChange({ ...value, [name]: !value[name] }); }}><Icon name={name} size={20} /><span><strong>{t(label)}</strong><small>{t(hint)}</small></span></button>)}
    </div>
  </div>;
}
