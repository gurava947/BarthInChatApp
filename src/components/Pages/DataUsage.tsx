// Settings › Data and storage › Data usage: what INChat sent and received on this device, by kind of network and kind of data.
import { useState } from "react";
import { ConfirmSheet } from "../Chats/Dialogs";
import { categories, networkKnown, networkNow, networks, resetDataUsage, sumUsage, useDataUsage, usageSince, type Network } from "../../utils/dataUsage";
import { setPrefs, usePrefs } from "../../utils/prefs";
import { Donut } from "./Donut";
import { formatBytes } from "./DataSettings";
import { Heading, ToggleRow } from "./SettingsSections";

const names: Record<Network, string> = { mobile: "mobile data", wifi: "Wi-Fi", roaming: "roaming" };

export function DataUsageScreen() {
  const totals = useDataUsage();
  const prefs = usePrefs();
  const [tab, setTab] = useState<Network | "all">("all");
  const [asking, setAsking] = useState(false);
  const sum = sumUsage(totals, tab);
  const parts = categories.map(([key, label, color]) => ({ key, label, color, bytes: sum[key].sent + sum[key].received }));
  const sent = categories.reduce((bytes, [key]) => bytes + sum[key].sent, 0);
  const received = categories.reduce((bytes, [key]) => bytes + sum[key].received, 0);
  const since = new Date(usageSince()).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
  return <>
    <div className="seg-tabs" role="tablist" aria-label="Network">
      {networks.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    <Donut key={tab} slices={parts} caption="used" empty="No data used yet" />
    <div className="usage-sums" role="group" aria-label="Sent and received">
      <span><small>Sent</small><b>{formatBytes(sent)}</b></span>
      <span><small>Received</small><b>{formatBytes(received)}</b></span>
    </div>
    <Heading>Network</Heading>
    <ToggleRow icon="location" title="I am roaming" description="Count data under Roaming until this is off" checked={prefs.roaming} onClick={() => setPrefs({ roaming: !prefs.roaming })} />
    <p className="settings-hint" role="status">{networkKnown() || prefs.roaming ? `Counting as ${names[networkNow()]} now.` : "This browser does not say which network it uses, so data counts as Wi-Fi."} Amounts are estimates of what INChat asked for and sent since {since}.</p>
    <div className="storage-summary">
      <button className="danger-button" type="button" onClick={() => setAsking(true)}>Reset statistics</button>
    </div>
    {asking && <ConfirmSheet title="Reset statistics" message="The counts for mobile data, Wi-Fi and roaming start again from zero." action="Reset" icon="refresh" danger={false} onConfirm={() => { resetDataUsage(); setAsking(false); }} onClose={() => setAsking(false)} />}
  </>;
}
