import { useState } from "react";
import { bubbleThemeGroups, defaultChatTheme, wallpaperThemeGroups } from "../../data/chatThemes";
import { themes } from "../../theme/themes";
import { usePrefs } from "../../utils/prefs";
import { themeById } from "../../theme/themes";
import { ThemeBar, ThemeCard } from "../Pages/ThemePanel";
import { Sheet } from "./Dialogs";
import type { ChatTheme } from "../../types";

const same = (one: ChatTheme, two: ChatTheme) => one.bubble === two.bubble && one.wallpaper === two.wallpaper;

/** The theme of one chat: one of the app's themes, or bubbles and a wallpaper of one's own. */
export function ChatThemePicker({ theme, darkMode, canShare, chatName, onChange, onClose }: {
  theme: ChatTheme;
  darkMode: boolean;
  canShare: boolean;
  chatName: string;
  onChange: (theme: ChatTheme, everyone: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const { colorTheme } = usePrefs();
  const [choice, setChoice] = useState(theme);
  const [everyone, setEveryone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apply = (next: ChatTheme) => {
    setBusy(true);
    setError("");
    onChange(next, everyone).then(onClose, (cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not save this theme.");
      setBusy(false);
    });
  };
  const own = !choice.bubble.startsWith("app-") && !same(choice, defaultChatTheme);
  const mixed = (part: Partial<ChatTheme>) => setChoice((current) => ({ ...(current.bubble.startsWith("app-") ? defaultChatTheme : current), ...part }));
  return <Sheet title="Chat theme" onClose={onClose} className="chat-theme-sheet">
    <div className="theme-grid" role="group" aria-label="Chat theme">
      <ThemeCard theme={themeById(colorTheme)} night={darkMode} label="Same as app" selected={same(choice, defaultChatTheme)} onPick={() => setChoice(defaultChatTheme)} />
      {themes.map((item) => <ThemeCard key={item.id} theme={item} night={darkMode} selected={choice.bubble === `app-${item.id}`} onPick={() => setChoice({ bubble: `app-${item.id}`, wallpaper: `app-${item.id}` })} />)}
    </div>
    <details className="theme-own" open={own}>
      <summary>Make your own</summary>
      <span className="settings-label">Message colour</span>
      <div className="theme-dots" role="group" aria-label="Message colour">{bubbleThemeGroups.flatMap((group) => group.options).map((option) => <button type="button" key={option.id} aria-label={option.label} title={option.label} aria-pressed={choice.bubble === option.id} style={{ background: option.mine }} onClick={() => mixed({ bubble: option.id })} />)}</div>
      <span className="settings-label">Wallpaper</span>
      <div className="theme-dots is-wall" role="group" aria-label="Wallpaper">
        <button type="button" aria-label="No wallpaper" title="No wallpaper" aria-pressed={choice.wallpaper === "none"} style={{ background: "var(--field)" }} onClick={() => mixed({ wallpaper: "none" })} />
        {wallpaperThemeGroups.flatMap((group) => group.options).map((option) => <button type="button" key={option.id} aria-label={option.label} title={option.label} aria-pressed={choice.wallpaper === option.id} style={{ background: option.background }} onClick={() => mixed({ wallpaper: option.id })} />)}
      </div>
    </details>
    {canShare && <div className="theme-scope" role="radiogroup" aria-label="Who sees this theme">
      <button type="button" role="radio" aria-checked={!everyone} onClick={() => setEveryone(false)}><strong>Only me</strong><small>Nobody else sees it</small></button>
      <button type="button" role="radio" aria-checked={everyone} onClick={() => setEveryone(true)}><strong>Everyone</strong><small>{chatName} sees it too</small></button>
    </div>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    <ThemeBar changed={!same(choice, theme) || everyone} normal={same(theme, defaultChatTheme) && same(choice, defaultChatTheme)} busy={busy} onCancel={onClose} onNormal={() => { setChoice(defaultChatTheme); apply(defaultChatTheme); }} onApply={() => apply(choice)} />
  </Sheet>;
}
