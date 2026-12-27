import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { appIcons, chatLookDefaults, nameColors, setPrefs, tryTheme, usePrefs, type Prefs, quickReactions } from "../../utils/prefs";
import { useLayer } from "../../utils/layers";
import { StyleSettings, ThemeSettings } from "./ThemePanel";
import { ColoursSheet } from "./ColoursSheet";
import { burst } from "../../utils/burst";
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

/** A list or a card that did not load: what went wrong, and a button that asks again. */
export function TryAgain({ problem, onAgain }: { problem: string; onAgain: () => void }) {
  return <div className="load-problem" role="alert"><p className="feed-error">{problem}</p><button type="button" className="row-button" onClick={onAgain}>Try again</button></div>;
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
    <span className="settings-label">Theme</span>
    <ThemeSettings darkMode={darkMode} userId={userId} />
    <StyleSettings />
    <label className="settings-label">Message text size · {prefs.textSize}<input type="range" min={12} max={22} value={prefs.textSize} onChange={(event) => setPrefs({ textSize: Number(event.target.value) })} /></label>
    <div className="chat-preview-sample" aria-hidden="true">
      <p className="sample-theirs"><span className="sample-quote"><b>You</b>What time is it?</span>It’s morning here ☀️</p>
      <p className="sample-mine">Looks good 👌</p>
    </div>

    <span className="settings-label">Chat wallpaper</span>
    <WallpaperGallery value={{ id: prefs.wallpaper, blur: prefs.wallpaperBlur, motion: prefs.wallpaperMotion }} plainId="none" plainLabel="None" themeId={prefs.colorTheme} night={darkMode} viewerId={userId} onChange={({ id, blur, motion }) => setPrefs({ wallpaper: id, wallpaperBlur: blur, wallpaperMotion: motion })} />
    <label className="settings-label">Darken wallpaper · {Math.round(prefs.wallpaperDim * 100)}%<input type="range" min={0} max={0.7} step={0.05} value={prefs.wallpaperDim} onChange={(event) => setPrefs({ wallpaperDim: Number(event.target.value) })} /></label>
    <p className="settings-hint">A single chat can use its own wallpaper from its ⋮ menu → Chat theme.</p>

    <span className="settings-label">Name colour</span>
    <div className="accent-row" role="group" aria-label="Name colour">{nameColors.map((color, index) => <button type="button" key={color} aria-label={`Name colour ${index + 1}`} aria-pressed={prefs.nameColor === color} style={{ background: color }} onClick={() => { setPrefs({ nameColor: color }); void api.saveProfile(userId, { nameColor: color }).catch(() => undefined); }} />)}</div>
    {user && <button type="button" className="colours-open" onClick={() => setColours(true)}><Icon name="palette" size={17} />More colours and icons</button>}
    {colours && user && <ColoursSheet user={user} avatarUrl={avatarUrl} start="name" onClose={() => setColours(false)} onSaved={() => onChanged?.()} onUser={onUser} />}

    <button type="button" className="tg-row" onClick={(event) => onToggleTheme(event.clientX, event.clientY)}><Icon name={darkMode ? "sun" : "moon"} size={19} /><span>Switch to {darkMode ? "day" : "night"} mode</span></button>

    <Choices label="Auto-night mode" value={themeMode} options={[["light", "Light"], ["dark", "Dark"], ["system", "System"], ["schedule", "7pm–7am"]]} onChange={onThemeMode} />
    <label className="settings-label">Message corners · {prefs.bubbleRadius}<input type="range" min={4} max={17} value={prefs.bubbleRadius} onChange={(event) => setPrefs({ bubbleRadius: Number(event.target.value) })} /></label>
    <Choices label="Chat list view" value={prefs.chatListLines} options={[[2, "Two lines"], [3, "Three lines"]]} onChange={(chatListLines) => setPrefs({ chatListLines })} />
    <button type="button" className="tg-row" onClick={() => setResetting(true)}><Icon name="refresh" size={19} /><span>Reset chat settings</span></button>
    {resetting && <ConfirmSheet title="Reset settings" message="Are you sure you want to reset text size and colour settings?" action="Reset" icon="refresh" danger={false} onConfirm={reset} onClose={() => setResetting(false)} />}

    <span className="settings-label">App icon</span>
    <div className="app-icon-row" role="group" aria-label="App icon">{appIcons.map((icon) => <button type="button" key={icon.id} aria-pressed={prefs.appIcon === icon.id} onClick={() => setPrefs({ appIcon: icon.id })}><i style={{ background: icon.tile }}><img src="/brand/symbol.webp" alt="" /></i><small>{icon.label}</small></button>)}</div>
    <p className="settings-hint">Changes the browser tab icon.</p>

    <SwipeWheel />

    <Heading>Motion and touch</Heading>
    <ToggleRow icon="ai" title="Animations" description="Sending, deleting, dialogs and moving themes" checked={prefs.animations} onClick={() => setPrefs({ animations: !prefs.animations })} />
    <ToggleRow icon="volumeUp" title="App sounds" description="Small sounds for sending and deleting" checked={prefs.appSounds} onClick={() => setPrefs({ appSounds: !prefs.appSounds })} />
    <ToggleRow icon="touchUp" title="Vibration" description="A short buzz on phones" checked={prefs.vibration} onClick={() => setPrefs({ vibration: !prefs.vibration })} />

    <span className="settings-label">Double tap on a message</span>
    <div className="quick-reactions" role="group" aria-label="Double tap reaction">{[...quickReactions, ""].map((emoji) => <button type="button" key={emoji} aria-label={emoji ? `React with ${emoji}` : "No reaction"} aria-pressed={prefs.quickReaction === emoji} onClick={(event) => { setPrefs({ quickReaction: emoji }); if (emoji) burst(emoji, event.currentTarget); }}>{emoji || "Off"}</button>)}</div>

    <Heading>Media and sound</Heading>
    <ToggleRow icon="image" title="Tap to show next media" description="Tap the sides of an open photo" checked={prefs.tapNextMedia} onClick={() => setPrefs({ tapNextMedia: !prefs.tapNextMedia })} />
    <ToggleRow icon="mic" title="Pause media while recording" description="Stops audio and video playing in INChat" checked={prefs.pauseWhileRecording} onClick={() => setPrefs({ pauseWhileRecording: !prefs.pauseWhileRecording })} />
    <ToggleRow icon="volumeUp" title="Play one thing at a time" description="Pause other media when a voice message plays" checked={prefs.pauseOthersWhilePlaying} onClick={() => setPrefs({ pauseOthersWhilePlaying: !prefs.pauseOthersWhilePlaying })} />
    <Choices label="Microphone for voice messages" value={prefs.microphoneId} options={[["", "System default"] as const, ...microphones.map((device, index) => [device.deviceId, device.label || `Microphone ${index + 1}`] as const)]} onChange={(microphoneId) => setPrefs({ microphoneId })} />

    <Heading>Other</Heading>
    <ToggleRow icon="send" title="Send with Enter" description="Off: Enter adds a line, Ctrl+Enter sends" checked={prefs.sendWithEnter} onClick={() => setPrefs({ sendWithEnter: !prefs.sendWithEnter })} />
    <ToggleRow icon="link" title="Open external links within the app" description="Links in messages open in a window inside INChat when the site allows it" checked={prefs.openLinksInApp} onClick={() => setPrefs({ openLinksInApp: !prefs.openLinksInApp })} />
    <ToggleRow icon="eyeOff" title="Show 18+ content" description="Off: photos and videos their sender marked 18+ stay blurred until you tap them" checked={prefs.showAdult} onClick={() => setPrefs({ showAdult: !prefs.showAdult })} />
    <Choices label="Distance units" value={prefs.distanceUnit} options={[["auto", "Automatic"], ["metric", "Kilometres"], ["imperial", "Miles"]]} onChange={(distanceUnit) => setPrefs({ distanceUnit })} />
  </div>;
}

type Overview = Awaited<ReturnType<typeof api.accountOverview>>;

function useOverview(userId: string) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    api.accountOverview(userId).then((next) => { if (active) setOverview(next); })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, "Could not load these settings.")); });
    return () => { active = false; };
  }, [userId, version]);
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.then(() => setVersion((value) => value + 1)).catch((cause: unknown) => setError(errorText(cause, "That change could not be saved.")));
  };
  return { overview, error, run, again: () => setVersion((value) => value + 1) };
}

export function BlockedUsers({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const { overview, error, run, again } = useOverview(userId);
  return <>
    <Heading>Blocked users</Heading>
    {overview?.blocked.map((person) => <div className="tg-row" key={person.id}><Icon name="block" size={18} /><span>{person.name}</span><button type="button" onClick={() => void run(api.setBlocked(userId, person.id, false)).then(onChanged)}>Unblock</button></div>)}
    {!overview && !error && <p className="tg-empty" role="status">Loading…</p>}
    {overview && !overview.blocked.length && <p className="settings-hint">Nobody is blocked.</p>}
    {error && (overview ? <p className="feed-error" role="alert">{error}</p> : <TryAgain problem={error} onAgain={again} />)}
  </>;
}

/** A QR code painted with the INChat gradient, on a white card so every scanner can read it. */
export function GradientQr({ value, label, name }: { value: string; label: string; name?: string }) {
  const [mask, setMask] = useState("");
  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(value, { width: 520, margin: 1, errorCorrectionLevel: "H", color: { dark: "#000000ff", light: "#00000000" } })
      .then((url) => { if (active) setMask(url); }).catch(() => { if (active) setMask(""); });
    return () => { active = false; };
  }, [value]);
  const initials = (name ?? "").trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
  return <div className="gradient-qr" role="img" aria-label={label}>
    {mask ? <span className="gradient-qr-code" style={{ WebkitMaskImage: `url(${mask})`, maskImage: `url(${mask})` }} /> : <span className="gradient-qr-loading">Preparing QR code…</span>}
    {mask && <span className="gradient-qr-badge">{initials || "IN"}</span>}
  </div>;
}
