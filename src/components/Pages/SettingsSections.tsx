import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { ConfirmSheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { appIcons, chatLookDefaults, nameColors, setPrefs, tryTheme, usePrefs, type Prefs, quickReactions } from "../../utils/prefs";
import { useLayer } from "../../utils/layers";
import { StyleSettings, ThemeSettings } from "./ThemePanel";
import { ColoursSheet } from "./ColoursSheet";
import { burst } from "../../utils/burst";
import { dissolve } from "../../utils/dust";
import { WallpaperGallery } from "./WallpaperGallery";
import { SwipeWheel } from "./DataSettings";
import type { IconName, User } from "../../types";

const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

export function Toggle({ checked, onClick, label }: { checked: boolean; onClick: () => void; label: string }) {
  return <button className={`toggle${checked ? " checked" : ""}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={(event) => { event.stopPropagation(); onClick(); }}><span /></button>;
}

export function ToggleRow({ icon, title, description, checked, onClick }: { icon: IconName; title: string; description: string; checked: boolean; onClick: () => void }) {
  return <div className="setting-row" onClick={onClick}>
    <span className="setting-icon"><Icon name={icon} size={19} /></span>
    <span className="setting-copy"><strong>{title}</strong><small>{description}</small></span>
    <Toggle checked={checked} onClick={onClick} label={title} />
  </div>;
}

export function SettingRow({ icon, title, description, trailing, onClick }: { icon: IconName; title: string; description: string; trailing?: ReactNode; onClick?: () => void }) {
  const contents = <>
    <span className="setting-icon"><Icon name={icon} size={19} /></span>
    <span className="setting-copy"><strong>{title}</strong><small>{description}</small></span>
    {trailing ?? <Icon name="chevron" size={18} className="setting-chevron" />}
  </>;
  return onClick
    ? <button className="setting-row setting-row-action" type="button" onClick={onClick}>{contents}</button>
    : <div className="setting-row">{contents}</div>;
}

/** A modern dropdown: the current choice on a pill, options in a floating list with a check mark. */
export function Choices<Value extends string | number>({ label, value, options, onChange }: { label: string; value: Value; options: readonly (readonly [Value, string])[]; onChange: (value: Value) => void }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toggle = () => {
    if (!open && box.current) {
      const rect = box.current.getBoundingClientRect();
      const nav = document.querySelector(".bottom-nav")?.getBoundingClientRect();
      const floor = nav && nav.height > 0 && nav.top > rect.bottom ? nav.top : window.innerHeight;
      const needed = Math.min(290, options.length * 42 + 16);
      setUp(floor - rect.bottom < needed && rect.top > needed);
    }
    setOpen((state) => !state);
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useLayer(() => setOpen(false), open);
  const current = options.find(([option]) => option === value)?.[1] ?? "";
  return <div className={`select-row${open ? " is-open" : ""}${up ? " opens-up" : ""}`} ref={box}>
    <span className="select-row-label">{label}</span>
    <button type="button" className="select-trigger" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current}`} onClick={toggle}>
      <span>{current}</span><Icon name="down" size={18} />
    </button>
    {open && <div className="select-menu" role="listbox" aria-label={label}>
      {options.map(([option, text]) => <button type="button" role="option" aria-selected={value === option} key={option} className={value === option ? "is-selected" : ""} onClick={() => { onChange(option); setOpen(false); }}>
        <span>{text}</span>{value === option && <Icon name="check" size={17} />}
      </button>)}
    </div>}
  </div>;
}

export const Heading = ({ children }: { children: ReactNode }) => <h2 className="settings-subheading">{children}</h2>;

export function ChatSettings({ userId, user, avatarUrl = "", onChanged, onUser, darkMode, onThemeMode, onToggleTheme }: {
  userId: string;
  /** The account itself, for the sheet of colours; onChanged reloads it after the sheet saved. */
  user?: User;
  avatarUrl?: string;
  onChanged?: () => void;
  onUser?: (user: User) => void;
  darkMode: boolean;
  onThemeMode: (mode: Exclude<Prefs["themeMode"], "">) => void;
  onToggleTheme: (x: number, y: number) => void;
}) {
  const prefs = usePrefs();
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [colours, setColours] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Plays the chosen delete animation on a sample message, which then comes back. */
  const showDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    const restore = await dissolve(".delete-demo .message-row", undefined, true);
    window.setTimeout(() => { restore(); setDeleting(false); }, 900);
  };
  /** Theme, text size, corners, wallpaper and name colour go back to what a new account has. */
  const reset = () => {
    tryTheme(null);
    setPrefs(chatLookDefaults());
    // The name colour is on the profile too, so the people one writes to see the same colour.
    void api.saveProfile(userId, { nameColor: nameColors[0] }).then(() => { if (user) onUser?.({ ...user, nameColor: nameColors[0] }); onChanged?.(); }).catch(() => undefined);
  };
  useEffect(() => {
    void navigator.mediaDevices?.enumerateDevices().then((devices) => setMicrophones(devices.filter((device) => device.kind === "audioinput" && device.deviceId))).catch(() => undefined);
  }, []);
  const themeMode = prefs.themeMode || (darkMode ? "dark" : "light");

  return <div className="appearance-block">
    <span className="settings-label">{t("Theme")}</span>
    <ThemeSettings darkMode={darkMode} userId={userId} />
    <StyleSettings />
    <label className="settings-label">{t("Message text size · {size}", { size: prefs.textSize })}<input type="range" min={12} max={22} value={prefs.textSize} onChange={(event) => setPrefs({ textSize: Number(event.target.value) })} /></label>
    <div className="chat-preview-sample" aria-hidden="true">
      <p className="sample-theirs"><span className="sample-quote"><b>{t("You")}</b>{t("What time is it?")}</span>{t("It’s morning here ☀️")}</p>
      <p className="sample-mine">{t("Looks good 👌")}</p>
    </div>

    <span className="settings-label">{t("Chat wallpaper")}</span>
    <WallpaperGallery value={{ id: prefs.wallpaper, blur: prefs.wallpaperBlur, motion: prefs.wallpaperMotion }} plainId="none" plainLabel={t("None")} themeId={prefs.colorTheme} night={darkMode} viewerId={userId} onChange={({ id, blur, motion }) => setPrefs({ wallpaper: id, wallpaperBlur: blur, wallpaperMotion: motion })} />
    <label className="settings-label">{t("Darken wallpaper · {percent}%", { percent: Math.round(prefs.wallpaperDim * 100) })}<input type="range" min={0} max={0.7} step={0.05} value={prefs.wallpaperDim} onChange={(event) => setPrefs({ wallpaperDim: Number(event.target.value) })} /></label>
    <p className="settings-hint">{t("A single chat can use its own wallpaper from its ⋮ menu → Chat theme.")}</p>

    <span className="settings-label">{t("Name colour")}</span>
    <div className="accent-row" role="group" aria-label={t("Name colour")}>{nameColors.map((color, index) => <button type="button" key={color} aria-label={t("Name colour {number}", { number: index + 1 })} aria-pressed={prefs.nameColor === color} style={{ background: color }} onClick={() => { setPrefs({ nameColor: color }); void api.saveProfile(userId, { nameColor: color }).catch(() => undefined); }} />)}</div>
    {user && <button type="button" className="colours-open" onClick={() => setColours(true)}><Icon name="palette" size={17} />{t("More colours and icons")}</button>}
    {colours && user && <ColoursSheet user={user} avatarUrl={avatarUrl} start="name" onClose={() => setColours(false)} onSaved={() => onChanged?.()} onUser={onUser} />}

    <button type="button" className="tg-row" onClick={(event) => onToggleTheme(event.clientX, event.clientY)}><Icon name={darkMode ? "sun" : "moon"} size={19} /><span>{darkMode ? t("Switch to day mode") : t("Switch to night mode")}</span></button>

    <Choices label={t("Auto-night mode")} value={themeMode} options={[["light", t("Light")], ["dark", t("Dark")], ["system", t("System")], ["schedule", t("7pm–7am")]]} onChange={onThemeMode} />
    <label className="settings-label">{t("Message corners · {radius}", { radius: prefs.bubbleRadius })}<input type="range" min={4} max={17} value={prefs.bubbleRadius} onChange={(event) => setPrefs({ bubbleRadius: Number(event.target.value) })} /></label>
    <Choices label={t("Chat list view")} value={prefs.chatListLines} options={[[2, t("Two lines")], [3, t("Three lines")]]} onChange={(chatListLines) => setPrefs({ chatListLines })} />
    <button type="button" className="tg-row" onClick={() => setResetting(true)}><Icon name="refresh" size={19} /><span>{t("Reset chat settings")}</span></button>
    {resetting && <ConfirmSheet title={t("Reset settings")} message={t("Are you sure you want to reset text size and colour settings?")} action={t("Reset")} icon="refresh" danger={false} onConfirm={reset} onClose={() => setResetting(false)} />}

    <span className="settings-label">{t("App icon")}</span>
    <div className="app-icon-row" role="group" aria-label={t("App icon")}>{appIcons.map((icon) => <button type="button" key={icon.id} aria-pressed={prefs.appIcon === icon.id} onClick={() => setPrefs({ appIcon: icon.id })}><i style={{ background: icon.tile }}><img src="/brand/symbol.webp" alt="" /></i><small>{t(icon.label)}</small></button>)}</div>
    <p className="settings-hint">{t("Changes the browser tab icon.")}</p>

    <SwipeWheel />

    <Heading>{t("Motion and touch")}</Heading>
    <ToggleRow icon="ai" title={t("Animations")} description={t("Sending, deleting, dialogs and moving themes")} checked={prefs.animations} onClick={() => setPrefs({ animations: !prefs.animations })} />
    <ToggleRow icon="volumeUp" title={t("App sounds")} description={t("Small sounds for sending and deleting")} checked={prefs.appSounds} onClick={() => setPrefs({ appSounds: !prefs.appSounds })} />
    <ToggleRow icon="touchUp" title={t("Vibration")} description={t("A short buzz on phones")} checked={prefs.vibration} onClick={() => setPrefs({ vibration: !prefs.vibration })} />

    <Choices label={t("Delete animation")} value={prefs.deleteAnimation} options={[["dust", t("Dust")], ["shatter", t("Glass")], ["crumple", t("Paper")], ["pop", t("Bubble")], ["slide", t("Slide")], ["none", t("None")]]} onChange={(deleteAnimation) => setPrefs({ deleteAnimation })} />
    <div className="delete-demo">
      <div className="message-row mine"><div className="message-bubble mine-bubble">{t("This message will be deleted ✨")}</div></div>
      <button type="button" className="delete-demo-play" disabled={deleting} onClick={() => void showDelete()}><Icon name="play" size={16} />{t("Preview")}</button>
    </div>

    <span className="settings-label">{t("Double tap on a message")}</span>
    <div className="quick-reactions" role="group" aria-label={t("Double tap reaction")}>{[...quickReactions, ""].map((emoji) => <button type="button" key={emoji} aria-label={emoji ? t("React with {emoji}", { emoji }) : t("No reaction")} aria-pressed={prefs.quickReaction === emoji} onClick={(event) => { setPrefs({ quickReaction: emoji }); if (emoji) burst(emoji, event.currentTarget); }}>{emoji || t("Off")}</button>)}</div>

    <Heading>{t("Media and sound")}</Heading>
    <ToggleRow icon="image" title={t("Tap to show next media")} description={t("Tap the sides of an open photo")} checked={prefs.tapNextMedia} onClick={() => setPrefs({ tapNextMedia: !prefs.tapNextMedia })} />
    <ToggleRow icon="mic" title={t("Pause media while recording")} description={t("Stops audio and video playing in INChat")} checked={prefs.pauseWhileRecording} onClick={() => setPrefs({ pauseWhileRecording: !prefs.pauseWhileRecording })} />
    <ToggleRow icon="volumeUp" title={t("Play one thing at a time")} description={t("Pause other media when a voice message plays")} checked={prefs.pauseOthersWhilePlaying} onClick={() => setPrefs({ pauseOthersWhilePlaying: !prefs.pauseOthersWhilePlaying })} />
    <Choices label={t("Microphone for voice messages")} value={prefs.microphoneId} options={[["", t("System default")] as const, ...microphones.map((device, index) => [device.deviceId, device.label || t("Microphone {number}", { number: index + 1 })] as const)]} onChange={(microphoneId) => setPrefs({ microphoneId })} />

    <Heading>{t("Other")}</Heading>
    <ToggleRow icon="delete" title={t("Ask before deleting")} description={t("Show a confirmation every time you delete something")} checked={prefs.deleteConfirm} onClick={() => setPrefs({ deleteConfirm: !prefs.deleteConfirm })} />
    <Choices label={t("When I delete my own messages")} value={prefs.deleteDefault} options={[["ask", t("Ask me each time")], ["me", t("Delete for me")], ["everyone", t("Delete for everyone")]]} onChange={(deleteDefault) => setPrefs({ deleteDefault })} />
    <Choices label={t("Undo time")} value={prefs.deleteUndoSeconds} options={[[0, t("Off")], [5, t("5 seconds")], [10, t("10 seconds")]]} onChange={(deleteUndoSeconds) => setPrefs({ deleteUndoSeconds })} />
    <p className="settings-hint">{t("\"Delete for everyone\" only applies to messages you sent. With an undo time, a bar lets you take the delete back before it is final.")}</p>
    <ToggleRow icon="send" title={t("Send with Enter")} description={t("Off: Enter adds a line, Ctrl+Enter sends")} checked={prefs.sendWithEnter} onClick={() => setPrefs({ sendWithEnter: !prefs.sendWithEnter })} />
    <ToggleRow icon="link" title={t("Open external links within the app")} description={t("Links in messages open in a window inside INChat when the site allows it")} checked={prefs.openLinksInApp} onClick={() => setPrefs({ openLinksInApp: !prefs.openLinksInApp })} />
    <ToggleRow icon="eyeOff" title={t("Show 18+ content")} description={t("Off: photos and videos their sender marked 18+ stay blurred until you tap them")} checked={prefs.showAdult} onClick={() => setPrefs({ showAdult: !prefs.showAdult })} />
    <Choices label={t("Distance units")} value={prefs.distanceUnit} options={[["auto", t("Automatic")], ["metric", t("Kilometres")], ["imperial", t("Miles")]]} onChange={(distanceUnit) => setPrefs({ distanceUnit })} />
  </div>;
}

type Overview = Awaited<ReturnType<typeof api.accountOverview>>;

function useOverview(userId: string) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api.accountOverview(userId).then((next) => { if (active) setOverview(next); })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, t("Could not load these settings."))); });
    return () => { active = false; };
  }, [userId, version]);
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.then(() => setVersion((value) => value + 1)).catch((cause: unknown) => setError(errorText(cause, t("That change could not be saved."))));
  };
  return { overview, error, run };
}

export function BlockedUsers({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const { overview, error, run } = useOverview(userId);
  return <>
    <Heading>{t("Blocked users")}</Heading>
    {overview?.blocked.map((person) => <div className="tg-row" key={person.id}><Icon name="block" size={18} /><span>{person.name}</span><button type="button" onClick={() => void run(api.setBlocked(userId, person.id, false)).then(onChanged)}>{t("Unblock")}</button></div>)}
    {overview && !overview.blocked.length && <p className="settings-hint">{t("Nobody is blocked.")}</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}
