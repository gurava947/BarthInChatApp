import { useState } from "react";
import { defaultChatTheme, followsApp, themeIdOf } from "../../data/chatThemes";
import { isOwnTheme, themeById, themes, type ThemeId } from "../../theme/themes";
import { usePrefs } from "../../utils/prefs";
import { withRing } from "../../utils/progress";
import { OwnThemes, ThemeBar, ThemeCard } from "../Pages/ThemePanel";
import { LookPreview, WallpaperGallery, type Backdrop } from "../Pages/WallpaperGallery";
import { Sheet } from "./Dialogs";
import type { ChatTheme, ChatWallpaperTheme } from "../../types";

const same = (one: ChatTheme, two: ChatTheme) => one.bubble === two.bubble && one.wallpaper === two.wallpaper && !one.blur === !two.blur && !one.motion === !two.motion;
/** The wallpaper that comes with the theme, rather than one chosen on its own. */
const comesWithTheme = (id: ChatWallpaperTheme) => id === "none" || id.startsWith("app-");

/** The theme of one chat: its colours, and what hangs behind its messages. */
export function ChatThemePicker({ theme, userId, darkMode, canShare, chatName, onChange, onClose }: {
  theme: ChatTheme;
  userId: string;
  darkMode: boolean;
  canShare: boolean;
  chatName: string;
  onChange: (theme: ChatTheme, everyone: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const prefs = usePrefs();
  const [tab, setTab] = useState<"theme" | "wallpaper">("theme");
  const [choice, setChoice] = useState(theme);
  const [everyone, setEveryone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apply = (next: ChatTheme) => {
    setBusy(true);
    setError("");
    withRing("Saving", onChange(next, everyone)).then(onClose, (cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not save this theme.");
      setBusy(false);
    });
  };
  const follows = followsApp(choice);
  const themeId = themeIdOf(choice, prefs.colorTheme);
  const wear = (id: ThemeId | "") => setChoice((current) => {
    const own = comesWithTheme(current.wallpaper);
    if (!id) return { ...current, bubble: own ? defaultChatTheme.bubble : "app", wallpaper: own ? "none" : current.wallpaper };
    return { ...current, bubble: `app-${id}`, wallpaper: own ? `app-${id}` : current.wallpaper };
  });
  const hang = ({ id, blur, motion }: Backdrop) => setChoice((current) => {
    const wallpaper = id === "none" && !followsApp(current) ? `app-${themeIdOf(current, prefs.colorTheme)}` as const : id;
    return { bubble: followsApp(current) ? wallpaper === "none" ? defaultChatTheme.bubble : "app" : current.bubble, wallpaper, ...(blur && { blur }), ...(motion && { motion }) };
  });
  const plain = comesWithTheme(choice.wallpaper);
  // While it saves, only the ring shows. A failed save brings the sheet back with the choice as it was.
  if (busy) return null;
  return <Sheet title="Chat theme" onClose={onClose} className="chat-theme-sheet">
    <LookPreview themeId={themeId} night={darkMode} viewerId={userId} backdrop={{ id: follows && plain ? prefs.wallpaper : choice.wallpaper, blur: Boolean(choice.blur) || follows && plain && prefs.wallpaperBlur, motion: Boolean(choice.motion) }} />
    <div className="look-tabs" role="tablist">{([["theme", "Theme"], ["wallpaper", "Wallpaper"]] as const).map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === "theme" ? <>
      <div className="theme-grid" role="group" aria-label="Chat theme">
        <ThemeCard theme={themeById(prefs.colorTheme)} night={darkMode} label="Same as app" selected={follows} onPick={() => wear("")} />
        {themes.map((item) => <ThemeCard key={item.id} theme={item} night={darkMode} selected={choice.bubble === `app-${item.id}`} onPick={() => wear(item.id)} />)}
      </div>
      <OwnThemes night={darkMode} chosen={!follows && isOwnTheme(themeId) ? themeId : ""} onPick={wear} />
    </> : <WallpaperGallery value={{ id: plain ? "none" : choice.wallpaper, blur: Boolean(choice.blur), motion: Boolean(choice.motion) }} plainId="none" plainLabel={follows ? "Same as app" : "Theme"} themeId={themeId} night={darkMode} viewerId={userId} onChange={hang} />}
    {canShare && <div className="theme-scope" role="radiogroup" aria-label="Who sees this theme">
      <button type="button" role="radio" aria-checked={!everyone} onClick={() => setEveryone(false)}><strong>Only me</strong><small>Nobody else sees it</small></button>
      <button type="button" role="radio" aria-checked={everyone} onClick={() => setEveryone(true)}><strong>Everyone</strong><small>{chatName} sees it too</small></button>
    </div>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    <ThemeBar changed={!same(choice, theme) || everyone} normal={same(theme, defaultChatTheme) && same(choice, defaultChatTheme)} busy={busy} onCancel={onClose} onNormal={() => { setChoice(defaultChatTheme); apply(defaultChatTheme); }} onApply={() => apply(choice)} />
  </Sheet>;
}
