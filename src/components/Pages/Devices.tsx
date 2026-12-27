import { useEffect, useState } from "react";
import { buzz } from "../../utils/prefs";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { Scanner } from "../Form/Scanner";
import { Icon } from "../Icon";
import { Choices, Toggle, TryAgain } from "./SettingsSections";
import { api } from "../../services/api";
import { linkIdIn } from "../../utils/scan";
import type { Device, DeviceList } from "../../types";

const reason = (cause: unknown) => cause instanceof Error ? cause.message : "That did not work. Try again.";
/** "Now", "12 min ago", "3 h ago", "2 Dec". */
function ago(time: string) {
  const minutes = Math.round((Date.now() - Date.parse(time)) / 60_000);
  if (minutes < 6) return "Active now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(time).toLocaleDateString([], { day: "numeric", month: "short" });
}
const full = (time: string) => new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const DeviceIcon = ({ device, size = 22 }: { device: Pick<Device, "phone">; size?: number }) => <Icon name={device.phone ? "phone" : "computer"} size={size} />;

/** Settings › Devices: everywhere this account is signed in. */
export function DeviceSettings() {
  const [list, setList] = useState<DeviceList | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  const [asking, setAsking] = useState("");
  const [scanning, setScanning] = useState(false);
  const [linking, setLinking] = useState("");
  const run = (action: Promise<DeviceList>) => action.then((next) => { setList(next); setError(""); }).catch((cause: unknown) => setError(reason(cause)));
  useEffect(() => {
    void run(api.devices());
    // Another device signed in or out while this page is open.
    const reload = () => void run(api.devices());
    window.addEventListener("inchat:devices", reload);
    return () => window.removeEventListener("inchat:devices", reload);
  }, []);
  const mine = list?.devices.find((device) => device.current);
  const others = list?.devices.filter((device) => !device.current) ?? [];
  const shown = list?.devices.find((device) => device.id === open);
  const row = (device: Device) => <button type="button" className="setting-row setting-row-action device-row" key={device.id} onClick={() => setOpen(device.id)}>
    <span className="device-icon" data-kind={device.phone ? "phone" : "computer"}><DeviceIcon device={device} /></span>
    <span className="setting-copy"><strong>{device.name}</strong><small>{[device.place, device.current ? "This device" : ago(device.seenAt)].filter(Boolean).join(" · ")}</small></span>
    {!device.confirmed && <em className="device-new">New</em>}
    <Icon name="chevron" size={18} className="setting-chevron" />
  </button>;
  return <>
    <div className="device-hero">
      <span aria-hidden="true"><Icon name="computer" size={54} /><Icon name="phone" size={34} /></span>
      <p>Use INChat on your computer too. Scan the code on its sign-in page with this phone.</p>
      <button type="button" className="primary-button" onClick={() => setScanning(true)}><Icon name="scan" size={20} />Link a device</button>
    </div>
    {mine && row(mine)}
    {others.length > 0 && <>
      <h2 className="settings-subheading">Other devices</h2>
      {others.map(row)}
      <button type="button" className="tg-row is-danger" onClick={() => setAsking("others")}><Icon name="logout" size={20} /><span>Sign out all other devices</span></button>
    </>}
    {list && <>
      <Choices label="Sign out when unused for" value={list.unusedDays} options={[[7, "1 week"], [30, "1 month"], [90, "3 months"], [180, "6 months"], [365, "1 year"]]} onChange={(days) => void run(api.setUnusedDays(days))} />
      <p className="settings-hint">A device that is not used for this long is signed out by itself.</p>
    </>}
    {!list && !error && <p className="tg-empty" role="status">Loading…</p>}
    {error && (list ? <p className="feed-error" role="alert">{error}</p> : <TryAgain problem={error} onAgain={() => { setError(""); void run(api.devices()); }} />)}
    {shown && <Sheet title={shown.current ? "This device" : "Device"} className="device-sheet" onClose={() => setOpen("")}>
      <div className="device-card">
        <span className="device-icon" data-kind={shown.phone ? "phone" : "computer"}><DeviceIcon device={shown} size={34} /></span>
        <strong>{shown.name}</strong>
        <small>{shown.current ? "Active now" : `Last used ${ago(shown.seenAt) === "Active now" ? "just now" : full(shown.seenAt)}`}</small>
      </div>
      <dl className="device-facts">
        {shown.place && <div><dt>Place</dt><dd>{shown.place}</dd></div>}
        <div><dt>Signed in</dt><dd>{full(shown.createdAt)}</dd></div>
        {shown.linked && <div><dt>How</dt><dd>By scanning a code</dd></div>}
        <div><dt>Ring for calls</dt><dd><Toggle label="Ring for calls" checked={shown.calls} onClick={() => void run(api.changeDevice(shown.id, { calls: !shown.calls }))} /></dd></div>
      </dl>
      {!shown.confirmed && <div className="tg-sheet-actions"><button type="button" className="is-primary" onClick={() => { void run(api.changeDevice(shown.id, { confirmed: true })); setOpen(""); }}>It was me</button></div>}
      {!shown.current && <div className="tg-sheet-actions"><button type="button" className="is-danger" onClick={() => { setOpen(""); setAsking(shown.id); }}>Sign out</button></div>}
    </Sheet>}
    {asking && <ConfirmSheet icon="logout" title={asking === "others" ? "Sign out everywhere else?" : "Sign out this device?"} message={asking === "others" ? "Every device except this one is signed out at once." : `${list?.devices.find((device) => device.id === asking)?.name ?? "It"} is signed out at once.`} action="Sign out" onClose={() => setAsking("")} onConfirm={() => void run(api.endDevice(asking))} />}
    {scanning && <Scanner title="Link a device" hint="Open INChat on your computer, choose “Use your phone”, and point the camera at the code." onClose={() => setScanning(false)} onFound={(text) => {
      const id = linkIdIn(text);
      if (!id) return "That is not a sign-in code from INChat.";
      setScanning(false);
      setLinking(id);
    }} />}
    {linking && <LinkSheet id={linking} onClose={() => { setLinking(""); void run(api.devices()); }} />}
  </>;
}

/** On the phone: let in the device whose picture was scanned. */
export function LinkSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const [about, setAbout] = useState<{ name: string; place: string; choices: number[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { api.linkInfo(id).then(setAbout).catch((cause: unknown) => setError(reason(cause))); }, [id]);
  const choose = async (number: number) => {
    setBusy(true);
    try {
      await api.approveLink(id, number);
      setDone(true);
      buzz(25);
    } catch (cause) {
      setError(reason(cause));
      setAbout(null);
    } finally {
      setBusy(false);
    }
  };
  return <Sheet title="Link a device" className="device-sheet" onClose={onClose}>
    {done ? <div className="device-card"><span className="done-tick" aria-hidden="true"><Icon name="check" size={40} /></span><strong>Signed in</strong><small>Your chats are opening on that device.</small></div>
      : error ? <div className="device-card"><span className="question-icon is-danger" aria-hidden="true"><Icon name="warning" size={26} /></span><strong>Not signed in</strong><small role="alert">{error}</small></div>
      : !about ? <div className="device-card" aria-busy="true"><span className="question-icon"><i className="spin" /></span><small>Checking the code…</small></div>
      : <>
        <div className="device-card"><span className="device-icon" data-kind="computer"><Icon name="computer" size={34} /></span><strong>{about.name}</strong><small>{about.place || "Wants to open your INChat"}</small></div>
        <p className="device-ask">Tap the number that device is showing.</p>
        <div className="device-numbers">{about.choices.map((number) => <button type="button" key={number} disabled={busy} onClick={() => void choose(number)}>{number}</button>)}</div>
        <p className="tg-hint">Only do this if you are in front of that device yourself. Anyone who is let in can read your chats.</p>
      </>}
    <div className="tg-sheet-actions"><button type="button" onClick={onClose}>{done || error ? "Close" : "Cancel"}</button></div>
  </Sheet>;
}

/** Told at once on every signed-in device when the account is opened somewhere new. */
export function NewSignIn({ device, onClose }: { device: { id: string; name: string; place: string }; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const answer = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    // The card stays until the answer has arrived: a stranger's device that was not signed out must not look as if it was.
    try { await action(); } catch (cause) { setProblem(reason(cause)); setBusy(false); return; }
    window.dispatchEvent(new Event("inchat:devices"));
    onClose();
  };
  return <div className="news-card" role="alert">
    <span className="question-icon" aria-hidden="true"><Icon name="shield" size={22} /></span>
    <span><strong>New sign-in</strong><small>{[device.name, device.place].filter(Boolean).join(", ")}. Was it you?</small>{problem && <small role="alert">Not done: {problem}</small>}</span>
    <div><button type="button" disabled={busy} onClick={() => void answer(() => api.changeDevice(device.id, { confirmed: true }))}>It was me</button><button type="button" className="is-danger" disabled={busy} onClick={() => void answer(() => api.endDevice(device.id))}>Sign it out</button></div>
  </div>;
}
