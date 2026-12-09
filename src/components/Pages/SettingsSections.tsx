import { useEffect, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { appIcons, colorThemes, nameColors, setPrefs, swipeActions, usePrefs, type ChatFolder, type Prefs } from "../../utils/prefs";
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

export function Choices<Value extends string | number>({ label, value, options, onChange }: { label: string; value: Value; options: readonly (readonly [Value, string])[]; onChange: (value: Value) => void }) {
  return <>
    <span className="settings-label">{label}</span>
    <div className="segmented is-wrap" role="group" aria-label={label}>{options.map(([option, text]) => <button type="button" key={option} aria-pressed={value === option} onClick={() => onChange(option)}>{text}</button>)}</div>
  </>;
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
    <label className="settings-label">Message text size · {prefs.textSize}<input type="range" min={12} max={22} value={prefs.textSize} onChange={(event) => setPrefs({ textSize: Number(event.target.value) })} /></label>
    <div className="chat-preview-sample" aria-hidden="true">
      <p className="sample-theirs"><span className="sample-quote"><b>You</b>What time is it?</span>It’s morning here ☀️</p>
      <p className="sample-mine">Looks good 👌</p>
    </div>

    <span className="settings-label">Chat wallpaper</span>
    <div className="wallpaper-row" role="group" aria-label="Chat wallpaper">{wallpapers.map(([id, label]) => <button type="button" key={id} className={`wallpaper-swatch is-${id}`} aria-pressed={prefs.wallpaper === id} onClick={() => setPrefs({ wallpaper: id })}><span>{label}</span></button>)}</div>
    <p className="settings-hint">A single chat can use its own wallpaper from its ⋮ menu → Chat theme.</p>

    <span className="settings-label">Name colour</span>
    <div className="accent-row" role="group" aria-label="Name colour">{nameColors.map((color, index) => <button type="button" key={color} aria-label={`Name colour ${index + 1}`} aria-pressed={prefs.nameColor === color} style={{ background: color }} onClick={() => setPrefs({ nameColor: color })} />)}</div>

    <span className="settings-label">Colour theme</span>
    <div className="theme-carousel" role="group" aria-label="Colour theme">{colorThemes.map((theme) => <button type="button" key={theme.id} aria-pressed={prefs.colorTheme === theme.id} onClick={() => setPrefs({ colorTheme: theme.id })}>
      <i style={{ background: theme.gradient || "linear-gradient(135deg, #3a3a3c 50%, #d1d1d6 50%)" }} /><span>{theme.emoji}</span><small>{theme.label}</small>
    </button>)}</div>
    <button type="button" className="tg-row" onClick={(event) => onToggleTheme(event.clientX, event.clientY)}><Icon name={darkMode ? "sun" : "moon"} size={19} /><span>Switch to {darkMode ? "day" : "night"} mode</span></button>

    <Choices label="Auto-night mode" value={themeMode} options={[["light", "Light"], ["dark", "Dark"], ["system", "System"], ["schedule", "7pm–7am"]]} onChange={onThemeMode} />
    <label className="settings-label">Message corners · {prefs.bubbleRadius}<input type="range" min={4} max={17} value={prefs.bubbleRadius} onChange={(event) => setPrefs({ bubbleRadius: Number(event.target.value) })} /></label>
    <Choices label="Chat list view" value={prefs.chatListLines} options={[[2, "Two lines"], [3, "Three lines"]]} onChange={(chatListLines) => setPrefs({ chatListLines })} />

    <span className="settings-label">App icon</span>
    <div className="app-icon-row" role="group" aria-label="App icon">{appIcons.map((icon) => <button type="button" key={icon.id} aria-pressed={prefs.appIcon === icon.id} onClick={() => setPrefs({ appIcon: icon.id })}><i style={{ background: `linear-gradient(45deg, ${icon.from}, ${icon.to})` }}>IN</i><small>{icon.label}</small></button>)}</div>
    <p className="settings-hint">Changes the browser tab icon.</p>

    <Choices label="Chat list swipe gesture (swipe left on touch screens)" value={prefs.swipeAction} options={swipeActions.map((action) => [action, swipeNames[action]] as const)} onChange={(swipeAction) => setPrefs({ swipeAction })} />
    <ToggleRow icon="ai" title="Animations" description="Transitions, delete effect and motion" checked={prefs.animations} onClick={() => setPrefs({ animations: !prefs.animations })} />

    <Heading>Media and sound</Heading>
    <ToggleRow icon="image" title="Tap to show next media" description="Tap the sides of an open photo" checked={prefs.tapNextMedia} onClick={() => setPrefs({ tapNextMedia: !prefs.tapNextMedia })} />
    <ToggleRow icon="mic" title="Pause media while recording" description="Stops audio and video playing in INChat" checked={prefs.pauseWhileRecording} onClick={() => setPrefs({ pauseWhileRecording: !prefs.pauseWhileRecording })} />
    <ToggleRow icon="volumeUp" title="Play one thing at a time" description="Pause other media when a voice message plays" checked={prefs.pauseOthersWhilePlaying} onClick={() => setPrefs({ pauseOthersWhilePlaying: !prefs.pauseOthersWhilePlaying })} />
    <label className="settings-label">Microphone for voice messages
      <select value={prefs.microphoneId} onChange={(event) => setPrefs({ microphoneId: event.target.value })}>
        <option value="">System default</option>
        {microphones.map((device, index) => <option value={device.deviceId} key={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
      </select>
    </label>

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
  const [image, setImage] = useState("");
  useEffect(() => {
    void QRCode.toDataURL(window.location.origin, { width: 440, margin: 1 }).then(setImage).catch(() => setImage(""));
  }, []);
  return <Sheet title="My QR code" onClose={onClose}>
    {image && <img className="my-qr" src={image} alt="QR code that opens INChat" />}
    <p className="tg-sheet-text">Scanning opens INChat at {window.location.origin}. Ask your friend to search for <strong>{user.name}</strong> and send a request.</p>
  </Sheet>;
}
