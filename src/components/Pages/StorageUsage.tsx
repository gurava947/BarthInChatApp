// Settings › Data and storage › Storage usage: what this device keeps by kind of file and by chat, one button that clears it, and when old files go by themselves.
import { useCallback, useEffect, useMemo, useState } from "react";
import { MiniFace } from "../Avatar/MiniFace";
import { Icon } from "../Icon";
import { appFilesBytes, clearDeviceFiles, forgetFiles, keptFiles, placeFiles, slices, sliceOf, sweepOldFiles, type Kept, type SliceKey } from "../../utils/deviceStorage";
import { autoRemoveDefaults, setPrefs, usePrefs, type AutoRemove } from "../../utils/prefs";
import type { Chat, IconName } from "../../types";
import { Donut } from "./Donut";
import { formatBytes } from "./DataSettings";
import { Choices, Heading } from "./SettingsSections";

type Tab = "chats" | "media" | "files";
const tabs: readonly (readonly [Tab, string])[] = [["chats", "Chats"], ["media", "Media"], ["files", "Files"]];
const keepOptions: readonly (readonly [number, string])[] = [[0, "Never"], [2, "After 2 days"], [7, "After 1 week"], [30, "After 1 month"], [90, "After 3 months"]];
const rules: readonly (readonly [keyof AutoRemove, string])[] = [["private", "Private chats"], ["group", "Groups"], ["story", "Posts and stories"]];
/** How many chats the list shows before "Show all". */
const firstRows = 10;

type Loaded = { files: Kept[]; app: number };
type Row = { id: string; name: string; initials: string; icon: IconName | null; bytes: number; files: Kept[] };

/** Bytes for each kind in the chart. */
function sizesOf({ files, app }: Loaded) {
  const sum = Object.fromEntries(slices.map(([key]) => [key, 0])) as Record<SliceKey, number>;
  for (const file of files) sum[sliceOf(file)] += file.bytes;
  sum.app = app;
  return sum;
}

/** Who a file belongs to in the list: a chat, or one of the places that are not a chat. */
function ownerOf(file: Kept, chats: Chat[]): Omit<Row, "bytes" | "files"> {
  const place = file.place;
  if (place?.chatId) {
    const chat = chats.find((item) => item.id === place.chatId);
    const name = chat?.name || place.chatName || "Chat";
    return { id: place.chatId, name, initials: chat?.initials ?? name.slice(0, 2).toUpperCase(), icon: null };
  }
  if (place?.kind === "story") return { id: "story", name: "Posts and stories", initials: "", icon: "movie" };
  if (place?.kind === "profile") return { id: "profile", name: "Profile photos", initials: "", icon: "user" };
  return { id: "none", name: "Not in a chat", initials: "", icon: "document" };
}

const inTab = (tab: Tab, file: Kept) => tab === "chats" || (tab === "media" ? file.type === "photo" || file.type === "sticker" || file.type === "video" : file.type === "voice" || file.type === "file");

export function StorageUsageScreen({ userId, chats }: { userId: string; chats: Chat[] }) {
  const prefs = usePrefs();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [tab, setTab] = useState<Tab>("chats");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const read = useCallback(async () => {
    const files = await keptFiles().catch(() => [] as Kept[]);
    await placeFiles(userId, files).catch(() => files);
    const next = { files, app: await appFilesBytes().catch(() => 0) };
    setLoaded(next);
    return next;
  }, [userId]);
  useEffect(() => { void read(); }, [read]);

  const sizes = useMemo(() => loaded ? sizesOf(loaded) : null, [loaded]);
  const parts = slices.map(([key, label, color]) => ({ key, label, color, bytes: sizes?.[key] ?? 0 }));
  const total = parts.reduce((sum, part) => sum + part.bytes, 0);

  const rows = useMemo<Row[]>(() => {
    const by = new Map<string, Row>();
    for (const file of loaded?.files ?? []) {
      if (!inTab(tab, file)) continue;
      const owner = ownerOf(file, chats);
      const row = by.get(owner.id) ?? { ...owner, bytes: 0, files: [] };
      row.bytes += file.bytes;
      row.files.push(file);
      by.set(owner.id, row);
    }
    return [...by.values()].sort((a, b) => b.bytes - a.bytes);
  }, [loaded, tab, chats]);

  const clearAll = async () => {
    setBusy(true);
    try {
      await clearDeviceFiles();
      const next = await read();
      setNote(`Cleared. ${formatBytes(Object.values(sizesOf(next)).reduce((sum, bytes) => sum + bytes, 0))} left.`);
    } catch { setNote("Could not clear. Try again."); }
    setBusy(false);
  };
  const clearRow = async (row: Row) => {
    try { await forgetFiles(row.files); } catch { setNote("Could not clear. Try again."); return; }
    await read();
    setNote(`${row.name}: ${formatBytes(row.bytes)} cleared.`);
  };
  const keep = (rule: keyof AutoRemove, days: number) => {
    setPrefs({ autoRemove: { ...autoRemoveDefaults, ...prefs.autoRemove, [rule]: days } });
    void sweepOldFiles(userId).then((gone) => {
      if (!gone) return;
      setNote(`${gone} old file${gone === 1 ? "" : "s"} removed.`);
      return read();
    });
  };

  const shown = all ? rows : rows.slice(0, firstRows);
  return <>
    {loaded === null ? <p className="tg-empty" role="status">Counting…</p> : <Donut slices={parts} caption="on this device" empty="Nothing kept" />}
    <div className="storage-summary">
      <button type="button" className="primary-button clear-cache" disabled={busy || total === 0} onClick={() => void clearAll()}>Clear cache<b>{formatBytes(total)}</b></button>
      {note && <small className="storage-preserve-note" role="status">{note}</small>}
    </div>
    <p className="settings-hint">Photos, voice messages and files that INChat kept so they open at once. They load again when needed. Messages stay on the server.</p>

    <Heading>Storage by chat</Heading>
    <div className="seg-tabs" role="tablist" aria-label="Storage by chat">
      {tabs.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => { setTab(id); setAll(false); }}>{label}</button>)}
    </div>
    {loaded !== null && rows.length === 0 && <p className="tg-empty">{tab === "chats" ? "No chat keeps anything on this device." : tab === "media" ? "No photos or videos kept." : "No voice messages or files kept."}</p>}
    <div className="storage-rows">
      {shown.map((row) => <div className="setting-row storage-row" key={row.id}>
        {row.icon ? <span className="setting-icon"><Icon name={row.icon} size={19} /></span> : <MiniFace id={row.id} initials={row.initials} className="storage-face" />}
        <span className="setting-copy"><strong>{row.name}</strong><small>{row.files.length} file{row.files.length === 1 ? "" : "s"}, {formatBytes(row.bytes)}</small></span>
        <button type="button" className="row-button" aria-label={`Clear ${row.name}`} onClick={() => void clearRow(row)}>Clear</button>
      </div>)}
    </div>
    {!all && rows.length > firstRows && <button type="button" className="row-button show-all" onClick={() => setAll(true)}>Show all {rows.length}</button>}

    <Heading>Remove from the cache</Heading>
    {rules.map(([rule, label]) => <Choices key={rule} label={label} value={prefs.autoRemove[rule] ?? autoRemoveDefaults[rule]} options={keepOptions} onChange={(days) => keep(rule, days)} />)}
    <p className="settings-hint">Files you opened stay on this device for the time you pick, then go by themselves. Never keeps them until you clear the cache.</p>
  </>;
}
