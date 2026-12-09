import { useEffect, useState, type CSSProperties } from "react";
import { bubbleThemeGroups, chatBubbleThemes, chatWallpaperThemes, defaultChatTheme, wallpaperThemeGroups } from "../../data/chatThemes";
import type { ChatTheme } from "../../types";
import { Icon } from "../Icon";
import { setPrefs, usePrefs } from "../../utils/prefs";

type ThemeSection = "bubbles" | "wallpapers" | "ai";

const bubblePreviewWallpaperGroup: Record<string, string> = {
  featured: "featured",
  nature: "nature",
  live: "live",
  minimal: "colour",
  doodle: "gradient",
};

function bubbleStyle(theme: { mine: string; mineText: string; theirs: string; theirsText: string }): CSSProperties {
  return {
    "--chat-bubble-mine": theme.mine,
    "--chat-bubble-mine-text": theme.mineText,
    "--chat-bubble-theirs": theme.theirs,
    "--chat-bubble-theirs-text": theme.theirsText,
  } as CSSProperties;
}

function bubblePreviewBackground(groupId: string, index: number) {
  const wallpaperGroupId = bubblePreviewWallpaperGroup[groupId];
  const wallpaperGroup = wallpaperThemeGroups.find((group) => group.id === wallpaperGroupId);
  return wallpaperGroup?.options[index]?.background ?? "linear-gradient(145deg, #edf4ef, #dcebe1)";
}

export function ChatThemePicker({ theme, onChange, onClose }: {
  theme: ChatTheme;
  onChange: (theme: ChatTheme) => Promise<void>;
  onClose: () => void;
}) {
  const [section, setSection] = useState<ThemeSection>("bubbles");
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const selectedBubble = chatBubbleThemes.find((option) => option.id === theme.bubble) ?? chatBubbleThemes[0];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, saving]);

  const saveTheme = async (nextTheme: ChatTheme) => {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await onChange(nextTheme);
      return true;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save this chat theme.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return <div className="chat-theme-backdrop" onClick={() => { if (!saving) onClose(); }}>
    <section className="chat-theme-picker" role="dialog" aria-modal="true" aria-busy={saving} aria-labelledby="chat-theme-title" onClick={(event) => event.stopPropagation()}>
      <header className="chat-theme-heading">
        <button className="icon-button" type="button" aria-label="Back to chat" title="Back to chat" disabled={saving} onClick={onClose}><Icon name="back" size={19} /></button>
        <h2 id="chat-theme-title">Chat theme</h2>
        <button className="chat-theme-preview-open" type="button" disabled={saving} onClick={() => setPreviewing(true)}><Icon name="image" size={16} /> Preview</button>
      </header>
      {previewing && <ThemePreview theme={theme} saving={saving} onApply={(next) => void saveTheme(next).then((saved) => { setPreviewing(false); if (saved) onClose(); })} onClose={() => setPreviewing(false)} />}
      <div className="chat-theme-sections" role="tablist" aria-label="Chat theme types">
        <button type="button" role="tab" aria-selected={section === "bubbles"} className={section === "bubbles" ? "selected" : ""} onClick={() => setSection("bubbles")}>
          <Icon name="chat" size={19} /><span>Chat bubble</span>
        </button>
        <button type="button" role="tab" aria-selected={section === "wallpapers"} className={section === "wallpapers" ? "selected" : ""} onClick={() => setSection("wallpapers")}>
          <Icon name="image" size={19} /><span>Wallpaper</span>
        </button>
        <button type="button" role="tab" aria-selected={section === "ai"} className={section === "ai" ? "selected" : ""} onClick={() => setSection("ai")}>
          <Icon name="ai" size={19} /><span>Use AI</span>
        </button>
      </div>
      {section === "bubbles" && <div className="chat-theme-groups" aria-label="Chat bubble themes">
        <section className="chat-theme-group" aria-label="Default chat theme">
          <h3>Reset</h3>
          <div className="chat-theme-rail">
            <button className={`chat-theme-tile${theme.bubble === defaultChatTheme.bubble && theme.wallpaper === defaultChatTheme.wallpaper ? " selected" : ""}`} type="button" aria-label="Default chat theme" aria-pressed={theme.bubble === defaultChatTheme.bubble && theme.wallpaper === defaultChatTheme.wallpaper} disabled={saving} onClick={() => void saveTheme(defaultChatTheme)}>
              <span className="chat-theme-preview" style={{ ...bubbleStyle(chatBubbleThemes.find((option) => option.id === defaultChatTheme.bubble) ?? chatBubbleThemes[0]), background: "linear-gradient(145deg, #f2f7f3, #e5efe8)" }}>
                <span className="theme-preview-incoming">Hey there</span><span className="theme-preview-outgoing">Hello!</span><span className="theme-preview-incoming short">Nice to see you</span>
              </span>
              <span className="chat-theme-tile-label"><strong>Default</strong>{theme.bubble === defaultChatTheme.bubble && theme.wallpaper === defaultChatTheme.wallpaper && <Icon name="check" size={15} />}</span>
            </button>
          </div>
        </section>
        {bubbleThemeGroups.map((group) => <section className="chat-theme-group" key={group.id} aria-label={`${group.title} chat bubbles`}>
          <h3>{group.title}</h3>
          <div className="chat-theme-rail">
            {group.options.map((option, index) => <button
              key={option.id}
              className={`chat-theme-tile${theme.bubble === option.id ? " selected" : ""}`}
              type="button"
              aria-label={`${option.label} bubble theme`}
              aria-pressed={theme.bubble === option.id}
              disabled={saving}
              onClick={() => void saveTheme({ ...theme, bubble: option.id })}
            >
              <span className="chat-theme-preview" style={{ ...bubbleStyle(option), background: bubblePreviewBackground(group.id, index) }}>
                <span className="theme-preview-incoming">Hey there</span>
                <span className="theme-preview-outgoing">Hello!</span>
                <span className="theme-preview-incoming short">Nice to see you</span>
              </span>
              <span className="chat-theme-tile-label"><strong>{option.label}</strong>{theme.bubble === option.id && <Icon name="check" size={15} />}</span>
            </button>)}
          </div>
        </section>)}
      </div>}
      {section === "wallpapers" && <div className="chat-theme-groups" aria-label="Chat wallpapers">
        {wallpaperThemeGroups.map((group) => <section className="chat-theme-group" key={group.id} aria-label={`${group.title} wallpapers`}>
          <h3>{group.title}</h3>
          <div className="chat-theme-rail">
            {group.options.map((option) => {
              const wallpaper = chatWallpaperThemes.find((item) => item.id === option.id);
              if (!wallpaper) return null;
              return <button
                key={option.id}
                className={`chat-theme-tile${theme.wallpaper === option.id ? " selected" : ""}`}
                type="button"
                aria-label={`${option.label} wallpaper`}
                aria-pressed={theme.wallpaper === option.id}
                disabled={saving}
                onClick={() => void saveTheme({ ...theme, wallpaper: option.id })}
              >
                <span className="chat-theme-preview" style={{ ...bubbleStyle(selectedBubble), background: wallpaper.background }}>
                  <span className="theme-preview-incoming">Hey there</span>
                  <span className="theme-preview-outgoing">Hello!</span>
                  <span className="theme-preview-incoming short">Nice to see you</span>
                </span>
                <span className="chat-theme-tile-label"><strong>{option.label}</strong>{theme.wallpaper === option.id && <Icon name="check" size={15} />}</span>
              </button>;
            })}
          </div>
        </section>)}
      </div>}
      {section === "ai" && <div className="chat-theme-ai-panel" role="status">
        <Icon name="ai" size={24} />
        <strong>AI themes are not configured yet</strong>
        <p>Choose a ready-made bubble or wallpaper theme, or configure an AI provider to create a custom look.</p>
      </div>}
      <footer className="chat-theme-footer">
        <span className={saveError ? "chat-theme-error" : ""} role={saveError ? "alert" : "status"}>
          {saveError || (saving ? "Saving for this chat…" : "Theme is saved for this chat.")}
        </span>
      </footer>
    </section>
  </div>;
}

/** Full-screen preview: swipe (or use the arrows) through bubble themes on this chat's wallpaper, dim the wallpaper, then apply. */
function ThemePreview({ theme, saving, onApply, onClose }: {
  theme: ChatTheme;
  saving: boolean;
  onApply: (theme: ChatTheme) => void;
  onClose: () => void;
}) {
  const { wallpaperDim } = usePrefs();
  const start = Math.max(0, chatBubbleThemes.findIndex((option) => option.id === theme.bubble));
  const [index, setIndex] = useState(start);
  const [touchX, setTouchX] = useState<number | null>(null);
  const option = chatBubbleThemes[index];
  const wallpaper = chatWallpaperThemes.find((item) => item.id === theme.wallpaper)?.background ?? "var(--chat-wallpaper-background, #e9efe9)";
  const move = (step: number) => setIndex((current) => (current + step + chatBubbleThemes.length) % chatBubbleThemes.length);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") move(-1);
      if (event.key === "ArrowRight") move(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const time = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return <div className="theme-preview-screen" role="dialog" aria-modal="true" aria-label="Theme preview"
    onTouchStart={(event) => setTouchX(event.touches[0].clientX)}
    onTouchEnd={(event) => {
      if (touchX === null) return;
      const distance = event.changedTouches[0].clientX - touchX;
      if (Math.abs(distance) > 40) move(distance < 0 ? 1 : -1);
      setTouchX(null);
    }}>
    <header className="theme-preview-header">
      <button className="icon-button" type="button" aria-label="Close preview" onClick={onClose}><Icon name="back" size={19} /></button>
      <h2>Preview</h2>
      <button className="theme-preview-apply" type="button" aria-label={`Apply ${option.label}`} disabled={saving} onClick={() => onApply({ ...theme, bubble: option.id })}><Icon name="check" size={20} /></button>
    </header>
    <div className="theme-preview-stage" style={{ ...bubbleStyle(option), background: wallpaper }}>
      <div className="theme-preview-dim" style={{ opacity: wallpaperDim }} />
      <div className="theme-preview-messages">
        <span className="theme-preview-day">Today</span>
        <p className="theme-preview-in">Swipe left or right to preview more themes 🎨✨<small>{time}</small></p>
        <p className="theme-preview-out">Only this chat will change.<small>{time} ✓✓</small></p>
        <p className="theme-preview-in">Use the slider to dim the wallpaper.<small>{time}</small></p>
      </div>
      <label className="theme-preview-slider">
        <Icon name="sun" size={16} />
        <input type="range" min={0} max={0.7} step={0.05} value={wallpaperDim} aria-label="Wallpaper dimming" onChange={(event) => setPrefs({ wallpaperDim: Number(event.target.value) })} />
      </label>
      <div className="theme-preview-nav">
        <button className="icon-button" type="button" aria-label="Previous theme" onClick={() => move(-1)}><Icon name="back" size={18} /></button>
        <span className="theme-preview-name"><i style={{ background: option.mine }} />{option.label} · {index + 1}/{chatBubbleThemes.length}</span>
        <button className="icon-button theme-preview-next" type="button" aria-label="Next theme" onClick={() => move(1)}><Icon name="back" size={18} /></button>
      </div>
    </div>
  </div>;
}
