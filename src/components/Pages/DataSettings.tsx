// Settings › Data and storage and Power saving: the storage chart, what loads by itself, and what may move.
import { applyMediaLimit, mediaCacheUse, mediaLimits } from "../../utils/mediaCache";
import { appFilesBytes, clearDeviceFiles } from "../../utils/deviceStorage";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { useBattery } from "../../utils/battery";
import { useFrames } from "../../utils/frames";
import { useSpeed } from "../../utils/speedLog";
import { t } from "../../i18n";
import { isSaving, setPrefs, swipeActions, usePrefs, type MovingPart, type SwipeAction } from "../../utils/prefs";
import type { IconName, StorageUsage } from "../../types";
import { Choices, Heading, SettingRow, ToggleRow } from "./SettingsSections";

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${Math.round(bytes)} bytes`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const kinds = [["photos", "Photos", "#3a86c8"], ["videos", "Videos", "#8b6ce0"], ["voice", "Voice messages", "#2f9c86"], ["files", "Files", "#e0793c"]] as const;

/** A ring with one arc for each kind of file. It draws itself when it appears; a tap shows one kind. */
export function UsageChart({ usage }: { usage: StorageUsage }) {
  const [drawn, setDrawn] = useState(false);
  const [picked, setPicked] = useState<typeof kinds[number][0] | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  const total = kinds.reduce((sum, [key]) => sum + usage[key], 0);
  const shown = kinds.find(([key]) => key === picked);
  let start = 0;
  return <div className="usage-block">
    <div className="usage-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="usage-track" cx="60" cy="60" r="50" />
        {total > 0 && kinds.map(([key, , color]) => {
          const share = usage[key] / total * 100;
          const from = start;
          start += share;
          if (!share) return null;
          const length = Math.max(0.6, share - (share > 99 ? 0 : 1.2));
          return <circle key={key} cx="60" cy="60" r="50" pathLength="100" stroke={color} className={picked && picked !== key ? "is-faint" : ""} strokeDasharray={share > 99.9 && drawn ? "101 0" : `${drawn ? length : 0} 100`} strokeDashoffset={-from} />;
        })}
      </svg>
      <span><strong className="usage-total">{formatBytes(shown ? usage[shown[0]] : total)}</strong><small>{shown ? t(shown[1]) : t("in all")}</small></span>
    </div>
    <div className="usage-list">{kinds.map(([key, label, color]) => <button type="button" className="usage-row" key={key} aria-pressed={picked === key} onClick={() => setPicked(picked === key ? null : key)}>
      <i style={{ background: color }} /><span>{t(label)}</span><small>{total ? Math.round(usage[key] / total * 100) : 0}%</small><em>{formatBytes(usage[key])}</em>
    </button>)}</div>
  </div>;
}

/** What INChat keeps in this browser, and a button that empties it. Messages live on the server and stay. */
export function DeviceCache() {
  const prefs = usePrefs();
  const [shell, setShell] = useState<number | null>(null);
  const [media, setMedia] = useState({ bytes: 0, files: 0 });
  const [state, setState] = useState<"" | "busy" | "done">("");
  const count = async () => {
    setMedia(await mediaCacheUse().catch(() => ({ bytes: 0, files: 0 })));
    setShell(await appFilesBytes());
  };
  useEffect(() => { void count().catch(() => setShell(0)); }, []);
  const clear = async () => {
    setState("busy");
    try {
      await clearDeviceFiles();
      await count();
    } catch { /* Nothing to clear then. */ }
    setState("done");
  };
  const bytes = shell === null ? null : shell + media.bytes;
  const limit = prefs.mediaCacheMB;
  return <>
    <SettingRow icon="refresh" title={t("Files kept on this device")} description={state === "done" ? t("Cleared. {size} left.", { size: formatBytes(bytes ?? 0) }) : bytes === null ? t("Counting…") : t(media.files === 1 ? "{size}: {count} photo and voice messages, and the app. They load again when needed." : "{size}: {count} photos and voice messages, and the app. They load again when needed.", { size: formatBytes(bytes), count: media.files })} trailing={<button type="button" className="row-button" disabled={state === "busy" || !bytes} onClick={() => void clear()}>{state === "busy" ? t("Clearing…") : t("Clear")}</button>} />
    <Choices label={t("Keep photos and voice messages")} value={limit} options={mediaLimits.map((size) => [size, size === 0 ? t("Do not keep") : size >= 1000 ? t("Up to {size} GB", { size: size / 1000 }) : t("Up to {size} MB", { size })] as const)} onChange={(mediaCacheMB) => { setPrefs({ mediaCacheMB }); void applyMediaLimit(mediaCacheMB).then(count); }} />
    {limit > 0 && <div className="cache-meter" role="meter" aria-label={t("Kept photos and voice messages")} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.round(media.bytes / 1048576)}><i style={{ transform: `scaleX(${Math.max(0.01, Math.min(1, media.bytes / (limit * 1048576)))})` }} /><small>{t("{used} of {limit}. The oldest go first when it is full.", { used: formatBytes(media.bytes), limit: limit >= 1000 ? `${limit / 1000} GB` : `${limit} MB` })}</small></div>}
  </>;
}

/** The loading switches of Data and storage. */
export function LoadSettings() {
  const prefs = usePrefs();
  return <>
    <ToggleRow icon="image" title={t("Load photos automatically")} description={t("Off: tap a photo to load it")} checked={prefs.autoLoadMedia} onClick={() => setPrefs({ autoLoadMedia: !prefs.autoLoadMedia })} />
    <ToggleRow icon="movie" title={t("Load videos automatically")} description={t("Off: tap a video to load it")} checked={prefs.autoLoadVideos} onClick={() => setPrefs({ autoLoadVideos: !prefs.autoLoadVideos })} />
    <ToggleRow icon="camera" title={t("Send photos in HD")} description={t("More detail, and more data")} checked={prefs.hdPhotos} onClick={() => setPrefs({ hdPhotos: !prefs.hdPhotos })} />
  </>;
}

type Part = { id: MovingPart; icon: IconName; title: string; description: string };
/** Everything that moves, in groups. A group shows how many of its parts may move. */
const powerGroups: { id: string; title: string; icon: IconName; parts: Part[] }[] = [
  { id: "stickers", title: "Stickers and GIFs", icon: "sticker", parts: [
    { id: "stickers", icon: "sticker", title: "Stickers", description: "Moving stickers in chats" },
    { id: "gifs", icon: "gif", title: "Autoplay GIFs", description: "GIFs in chats and in the GIF panel" },
  ] },
  { id: "chats", title: "Effects in chats", icon: "chat", parts: [
    { id: "messages", icon: "chat", title: "Messages", description: "Sending, deleting and reactions" },
    { id: "walls", icon: "wallpaper", title: "Chat backgrounds", description: "Waves and moving colours" },
    { id: "dust", icon: "delete", title: "Delete effects", description: "Dust, shards and bubbles when a message goes" },
    { id: "particles", icon: "star", title: "Particles", description: "Flying reactions, hearts and falling emoji" },
    { id: "spoiler", icon: "eyeOff", title: "Hidden media shimmer", description: "The moving sheen over media marked 18+" },
  ] },
  { id: "look", title: "Look of the app", icon: "motion", parts: [
    { id: "interface", icon: "motion", title: "Screens and dialogs", description: "Sliding, opening and closing" },
    { id: "fades", icon: "timer", title: "Smooth transitions", description: "Colours, switches and bars ease instead of jumping" },
    { id: "glass", icon: "blur", title: "Glass", description: "Blur behind bars, menus and dialogs" },
    { id: "liquid", icon: "contrast", title: "Liquid glass", description: "The bending edge of liquid glass" },
  ] },
  { id: "media", title: "Video and calls", icon: "video", parts: [
    { id: "videos", icon: "movie", title: "Autoplay videos", description: "Round videos and videos in the feed" },
    { id: "calls", icon: "call", title: "Animations in calls", description: "Rings and pulses on the call screen" },
  ] },
];

/** One group of switches with its count ("2/2") and an arrow that folds it. */
function PowerGroup({ title, icon, parts, resting }: { title: string; icon: IconName; parts: Part[]; resting: boolean }) {
  const { stillParts } = usePrefs();
  const [open, setOpen] = useState(true);
  const moving = resting ? 0 : parts.filter(({ id }) => !stillParts.includes(id)).length;
  return <section className="power-group">
    <button type="button" className="power-group-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name={icon} size={20} /><strong>{t(title)}</strong><span className="power-count" aria-label={t("{moving} of {total} may move", { moving, total: parts.length })}>{moving}/{parts.length}</span><Icon name="chevron" size={18} />
    </button>
    {open && <div className={`power-parts${resting ? " is-resting" : ""}`}>{parts.map(({ id, icon: partIcon, title: partTitle, description }) => <ToggleRow key={id} icon={partIcon} title={t(partTitle)} description={t(description)} checked={!stillParts.includes(id)} onClick={() => setPrefs({ stillParts: stillParts.includes(id) ? stillParts.filter((part) => part !== id) : [...stillParts, id] })} />)}</div>}
  </section>;
}

/** What the app measured here since it was opened. Someone who finds INChat slow can send a picture of it. */
function SpeedOfDevice() {
  const { start, tap, frame, long, memory, gaps } = useSpeed();
  const none = t("not measured yet");
  const rows: [string, string][] = [
    [t("Opening INChat"), start === null ? none : `${(start / 1000).toFixed(1)} s`],
    [t("Answer to a tap"), tap === null ? none : `${tap} ms`],
    [t("One frame while moving"), frame === null ? none : `${frame.toFixed(1)} ms`],
    [t("Times the app stood still"), String(long)],
    ...(memory ? [[t("Memory in use"), `${memory} MB`] as [string, string]] : []),
  ];
  return <>
    <Heading>{t("Speed on this device")}</Heading>
    <dl className="speed-list">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    {gaps.length < 60 && <p className="settings-hint">{t("Use INChat for a minute, scroll a chat and Reels, then come back here.")}</p>}
  </>;
}

export function PowerSettings() {
  const prefs = usePrefs();
  const battery = useBattery();
  const { rate, slow } = useFrames();
  const saving = isSaving();
  return <>
    <ToggleRow icon="power" title={t("Power saving")} description={t("Stops everything below")} checked={prefs.powerSaving} onClick={() => setPrefs({ powerSaving: !prefs.powerSaving })} />
    <label className="settings-label power-slider">{t("Start by itself · {when}", { when: prefs.saveBelow ? t("battery below {percent}%", { percent: prefs.saveBelow }) : t("never") })}<input type="range" min={0} max={50} step={5} value={prefs.saveBelow} onChange={(event) => setPrefs({ saveBelow: Number(event.target.value) })} /></label>
    <p className="settings-hint">{battery === null ? t("This browser does not share the battery level, so power saving starts only by hand.") : t("Battery now: {percent}%.", { percent: battery })} {saving ? t("Power saving is on.") : ""}</p>
    <Heading>{t("What may move")}</Heading>
    {powerGroups.map((group) => <PowerGroup key={group.id} title={group.title} icon={group.icon} parts={group.parts} resting={saving} />)}
    <SettingRow icon="flash" title={t("This screen")} description={slow ? t("{rate} frames a second. Effects are lighter because this device fell behind.", { rate }) : t("{rate} frames a second. Animations follow it.", { rate })} trailing={<span />} />
    <SpeedOfDevice />
  </>;
}

const swipes: Record<SwipeAction, { label: string; icon: IconName }> = {
  archive: { label: "Archive", icon: "archive" },
  pin: { label: "Pin", icon: "pin" },
  mute: { label: "Mute", icon: "mute" },
  delete: { label: "Delete", icon: "delete" },
  read: { label: "Mark read", icon: "checkAll" },
  folder: { label: "Add to folder", icon: "folder" },
  off: { label: "Off", icon: "close" },
};
const tall = 44;

/** A wheel to choose what swiping a chat left does, next to a chat that shows it. */
export function SwipeWheel() {
  const { swipeAction } = usePrefs();
  const wheel = useRef<HTMLDivElement>(null);
  const rest = useRef(0);
  const place = swipeActions.indexOf(swipeAction);
  useEffect(() => {
    const box = wheel.current;
    if (box && Math.round(box.scrollTop / tall) !== place) box.scrollTo({ top: place * tall });
  }, [place]);
  useEffect(() => () => window.clearTimeout(rest.current), []);
  const settled = () => {
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => {
      const next = wheel.current && swipeActions[Math.round(wheel.current.scrollTop / tall)];
      if (next && next !== swipeAction) setPrefs({ swipeAction: next });
    }, 140);
  };
  const { icon, label } = swipes[swipeAction];
  return <div className="swipe-picker">
    <span className="settings-label">{t("Swipe a chat left")}</span>
    <div className="swipe-picker-row">
      <div className={`swipe-demo is-${swipeAction}`} aria-hidden="true">
        <span className={`swipe-demo-under is-${swipeAction}`}><Icon name={icon} size={20} /><small key={label}>{t(label)}</small></span>
        <span className="swipe-demo-chat"><i /><b><u /><u /></b></span>
      </div>
      <div className="swipe-wheel" ref={wheel} role="listbox" aria-label={t("Swipe a chat left")} onScroll={settled}>
        {swipeActions.map((action, index) => <button type="button" role="option" aria-selected={action === swipeAction} key={action} onClick={() => { setPrefs({ swipeAction: action }); wheel.current?.scrollTo({ top: index * tall, behavior: "smooth" }); }}>{t(swipes[action].label)}</button>)}
      </div>
    </div>
  </div>;
}
