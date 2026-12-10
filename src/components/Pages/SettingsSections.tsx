import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { appIcons, nameColors, setPrefs, swipeActions, usePrefs, type ChatFolder, type Prefs } from "../../utils/prefs";
import { ThemeSettings } from "./ThemePanel";
import type { Chat, IconName, User } from "../../types";

const loadSupabase = async () => (await import("../../services/supabase")).supabase;
const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

export function Toggle({ checked, onClick, label }: { checked: boolean; onClick: () => void; label: string }) {
  return <button className={`toggle${checked ? " checked" : ""}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={(event) => { event.stopPropagation(); onClick(); }}><span /></button>;
}

export function ToggleRow({ icon, title, description, checked, onClick }: { icon: IconName; title: string; description: string; checked: boolean; onClick: () => void }) {
  return <div className="setting-row">
    <span className="setting-icon"><Icon name={icon} size={19} /></span>
    <span className="setting-copy"><strong>{title}</strong><small>{description}</small></span>
    <Toggle checked={checked} onClick={onClick} label={title} />
  </div>;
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
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);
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
const swipeNames = { archive: "Archive", pin: "Pin", mute: "Mute", delete: "Delete", read: "Mark read", folder: "Add to folder", off: "Off" } as const;
const wallpapers = [["doodle", "Doodle"], ["dots", "Dots"], ["waves", "Waves"], ["plain", "Plain"]] as const;

export function ChatSettings({ darkMode, onThemeMode, onToggleTheme }: {
  darkMode: boolean;
  onThemeMode: (mode: Exclude<Prefs["themeMode"], "">) => void;
  onToggleTheme: (x: number, y: number) => void;
}) {
  const prefs = usePrefs();
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    void navigator.mediaDevices?.enumerateDevices().then((devices) => setMicrophones(devices.filter((device) => device.kind === "audioinput" && device.deviceId))).catch(() => undefined);
  }, []);
  const themeMode = prefs.themeMode || (darkMode ? "dark" : "light");

  return <div className="appearance-block">
    <span className="settings-label">Theme</span>
    <ThemeSettings darkMode={darkMode} />
    <label className="settings-label">Message text size · {prefs.textSize}<input type="range" min={12} max={22} value={prefs.textSize} onChange={(event) => setPrefs({ textSize: Number(event.target.value) })} /></label>
    <div className="chat-preview-sample" aria-hidden="true">
      <p className="sample-theirs"><span className="sample-quote"><b>You</b>What time is it?</span>It’s morning here ☀️</p>
      <p className="sample-mine">Looks good 👌</p>
    </div>

    <span className="settings-label">Chat wallpaper</span>
    <div className="wallpaper-row" role="group" aria-label="Chat wallpaper">{wallpapers.map(([id, label]) => <button type="button" key={id} className={`wallpaper-swatch is-${id}`} aria-pressed={prefs.wallpaper === id} onClick={() => setPrefs({ wallpaper: id })}><span>{label}</span></button>)}</div>
    <label className="settings-label">Darken wallpaper · {Math.round(prefs.wallpaperDim * 100)}%<input type="range" min={0} max={0.7} step={0.05} value={prefs.wallpaperDim} onChange={(event) => setPrefs({ wallpaperDim: Number(event.target.value) })} /></label>
    <p className="settings-hint">A single chat can use its own wallpaper from its ⋮ menu → Chat theme.</p>

    <span className="settings-label">Name colour</span>
    <div className="accent-row" role="group" aria-label="Name colour">{nameColors.map((color, index) => <button type="button" key={color} aria-label={`Name colour ${index + 1}`} aria-pressed={prefs.nameColor === color} style={{ background: color }} onClick={() => setPrefs({ nameColor: color })} />)}</div>

    <button type="button" className="tg-row" onClick={(event) => onToggleTheme(event.clientX, event.clientY)}><Icon name={darkMode ? "sun" : "moon"} size={19} /><span>Switch to {darkMode ? "day" : "night"} mode</span></button>

    <Choices label="Auto-night mode" value={themeMode} options={[["light", "Light"], ["dark", "Dark"], ["system", "System"], ["schedule", "7pm–7am"]]} onChange={onThemeMode} />
    <label className="settings-label">Message corners · {prefs.bubbleRadius}<input type="range" min={4} max={17} value={prefs.bubbleRadius} onChange={(event) => setPrefs({ bubbleRadius: Number(event.target.value) })} /></label>
    <Choices label="Chat list view" value={prefs.chatListLines} options={[[2, "Two lines"], [3, "Three lines"]]} onChange={(chatListLines) => setPrefs({ chatListLines })} />

    <span className="settings-label">App icon</span>
    <div className="app-icon-row" role="group" aria-label="App icon">{appIcons.map((icon) => <button type="button" key={icon.id} aria-pressed={prefs.appIcon === icon.id} onClick={() => setPrefs({ appIcon: icon.id })}><i style={{ background: icon.tile }}><img src="/brand/symbol.webp" alt="" /></i><small>{icon.label}</small></button>)}</div>
    <p className="settings-hint">Changes the browser tab icon.</p>

    <Choices label="Chat list swipe gesture (swipe left on touch screens)" value={prefs.swipeAction} options={swipeActions.map((action) => [action, swipeNames[action]] as const)} onChange={(swipeAction) => setPrefs({ swipeAction })} />

    <Heading>Motion and touch</Heading>
    <ToggleRow icon="ai" title="Animations" description="Sending, deleting, dialogs and moving themes" checked={prefs.animations} onClick={() => setPrefs({ animations: !prefs.animations })} />
    <ToggleRow icon="volumeUp" title="App sounds" description="Small sounds for sending and deleting" checked={prefs.appSounds} onClick={() => setPrefs({ appSounds: !prefs.appSounds })} />
    <ToggleRow icon="touchUp" title="Vibration" description="A short buzz on phones" checked={prefs.vibration} onClick={() => setPrefs({ vibration: !prefs.vibration })} />

    <Heading>Media and sound</Heading>
    <ToggleRow icon="image" title="Tap to show next media" description="Tap the sides of an open photo" checked={prefs.tapNextMedia} onClick={() => setPrefs({ tapNextMedia: !prefs.tapNextMedia })} />
    <ToggleRow icon="mic" title="Pause media while recording" description="Stops audio and video playing in INChat" checked={prefs.pauseWhileRecording} onClick={() => setPrefs({ pauseWhileRecording: !prefs.pauseWhileRecording })} />
    <ToggleRow icon="volumeUp" title="Play one thing at a time" description="Pause other media when a voice message plays" checked={prefs.pauseOthersWhilePlaying} onClick={() => setPrefs({ pauseOthersWhilePlaying: !prefs.pauseOthersWhilePlaying })} />
    <Choices label="Microphone for voice messages" value={prefs.microphoneId} options={[["", "System default"] as const, ...microphones.map((device, index) => [device.deviceId, device.label || `Microphone ${index + 1}`] as const)]} onChange={(microphoneId) => setPrefs({ microphoneId })} />

    <Heading>Other</Heading>
    <ToggleRow icon="send" title="Send with Enter" description="Off: Enter adds a line, Ctrl+Enter sends" checked={prefs.sendWithEnter} onClick={() => setPrefs({ sendWithEnter: !prefs.sendWithEnter })} />
    <Choices label="Distance units" value={prefs.distanceUnit} options={[["auto", "Automatic"], ["metric", "Kilometres"], ["imperial", "Miles"]]} onChange={(distanceUnit) => setPrefs({ distanceUnit })} />
  </div>;
}

export function FolderSettings({ chats }: { chats: Chat[] }) {
  const { folders } = usePrefs();
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState("");
  const editing = folders.find((folder) => folder.id === editingId);
  const update = (folder: ChatFolder) => setPrefs({ folders: folders.map((item) => item.id === folder.id ? folder : item) });

  return <div className="appearance-block">
    <p className="settings-hint">Folders appear as tabs above your chat list. They are saved on this device.</p>
    <form className="settings-form" onSubmit={(event) => {
      event.preventDefault();
      const folder = { id: crypto.randomUUID?.() ?? String(Date.now()), name: name.trim(), chatIds: [] };
      setPrefs({ folders: [...folders, folder] });
      setName("");
      setEditingId(folder.id);
    }}>
      <label>New folder name<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
      <button className="primary-button" type="submit" disabled={!name.trim()}>Create folder</button>
    </form>
    {folders.map((folder) => <button type="button" className="tg-row" key={folder.id} onClick={() => setEditingId(folder.id)}><Icon name="folder" size={19} /><span>{folder.name}</span><small>{folder.chatIds.length} chats</small></button>)}
    {editing && <Sheet title={editing.name} onClose={() => setEditingId("")}>
      {chats.map((chat) => <label className="tg-row" key={chat.id}><span>{chat.name}</span><input type="checkbox" checked={editing.chatIds.includes(chat.id)} onChange={() => update({ ...editing, chatIds: editing.chatIds.includes(chat.id) ? editing.chatIds.filter((id) => id !== chat.id) : [...editing.chatIds, chat.id] })} /></label>)}
      <div className="tg-sheet-actions">
        <button type="button" className="is-danger" onClick={() => { setPrefs({ folders: folders.filter((folder) => folder.id !== editing.id) }); setEditingId(""); }}>Delete folder</button>
        <button type="button" className="is-primary" onClick={() => setEditingId("")}>Done</button>
      </div>
    </Sheet>}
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
      .catch((cause: unknown) => { if (active) setError(errorText(cause, "Could not load these settings.")); });
    return () => { active = false; };
  }, [userId, version]);
  const run = (work: Promise<unknown>) => {
    setError("");
    return work.then(() => setVersion((value) => value + 1)).catch((cause: unknown) => setError(errorText(cause, "That change could not be saved.")));
  };
  return { overview, error, run };
}

export function BlockedUsers({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const { overview, error, run } = useOverview(userId);
  return <>
    <Heading>Blocked users</Heading>
    {overview?.blocked.map((person) => <div className="tg-row" key={person.id}><Icon name="block" size={18} /><span>{person.name}</span><button type="button" onClick={() => void run(api.setBlocked(userId, person.id, false)).then(onChanged)}>Unblock</button></div>)}
    {overview && !overview.blocked.length && <p className="settings-hint">Nobody is blocked.</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </>;
}

function deviceName(agent: string) {
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const system = /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "this system";
  return `${browser} on ${system}`;
}

export function DeviceSettings({ user }: { user: User }) {
  const { overview, error, run } = useOverview(user.id);
  const [confirming, setConfirming] = useState(false);
  const endOthers = () => run((async () => {
    const { error: signOutError } = await (await loadSupabase()).auth.signOut({ scope: "others" });
    if (signOutError) throw signOutError;
    await api.forgetOtherDevices(user.id);
  })());
  return <>
    {overview?.devices.map((device) => <div className="setting-row" key={device.id}>
      <span className="setting-icon"><Icon name="devices" size={19} /></span>
      <span className="setting-copy"><strong>{deviceName(device.agent)}</strong><small>{device.current ? "This device" : `Last active ${new Date(device.lastActive).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`}</small></span>
    </div>)}
    <button type="button" className="tg-row is-danger" onClick={() => setConfirming(true)}><Icon name="lock" size={18} /><span>Sign out all other devices</span></button>
    {error && <p className="feed-error" role="alert">{error}</p>}
    {confirming && <ConfirmSheet title="Sign out other devices" message="Every other browser signed in to this account will have to sign in again." action="Sign out others" onClose={() => setConfirming(false)} onConfirm={() => void endOthers()} />}
  </>;
}

export function MyQrCode({ user, onClose }: { user: User; onClose: () => void }) {
  return <Sheet title="My QR code" onClose={onClose}>
    <GradientQr value={window.location.origin} label="QR code that opens INChat" name={user.name} />
    <div className="qr-caption">
      <strong>Scan to open INChat</strong>
      <span>Then search for <b>{user.name}</b> to connect.</span>
    </div>
  </Sheet>;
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
