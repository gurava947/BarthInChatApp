// Settings › Data and storage › Auto-download media: for each kind of network, how big a photo, video or file may be to load by itself, and which received photos are saved to the device.
import { useState } from "react";
import { ConfirmSheet } from "../Chats/Dialogs";
import { autoDownloadDefaults, setPrefs, usePrefs } from "../../utils/prefs";
import { downloadKinds, downloadNetworks, limitFor, sizeChoices, type DownloadKind } from "../../utils/autoDownload";
import { networkNow, type Network } from "../../utils/dataUsage";
import { Choices, Heading, ToggleRow } from "./SettingsSections";

export function AutoDownloadScreen() {
  const prefs = usePrefs();
  const [asking, setAsking] = useState(false);
  const now = networkNow();
  const choose = (network: Network, kind: DownloadKind, size: number) => setPrefs({
    autoDownload: { ...autoDownloadDefaults, ...prefs.autoDownload, [network]: { ...autoDownloadDefaults[network], ...prefs.autoDownload?.[network], [kind]: size } },
  });
  return <>
    <p className="settings-hint">What loads by itself in a chat, by the network this device is on. Bigger files wait for a tap. Load photos automatically and Load videos automatically must be on for photos and videos to load by themselves.</p>
    {downloadNetworks.map(([network, title]) => <div className="auto-group" role="group" aria-label={title} key={network}>
      <Heading>{title}{now === network && <span className="now-tag">now</span>}</Heading>
      {downloadKinds.map(([kind, label]) => <Choices key={kind} label={label} value={limitFor(prefs.autoDownload, network, kind)} options={sizeChoices} onChange={(size) => choose(network, kind, size)} />)}
    </div>)}
    <div className="storage-summary">
      <button className="danger-button" type="button" onClick={() => setAsking(true)}>Reset auto-download settings</button>
    </div>
    <Heading>Save to gallery</Heading>
    <ToggleRow icon="download" title="Private chats" description="Photos and videos you receive are saved to this device when you open them" checked={prefs.saveToGallery.private} onClick={() => setPrefs({ saveToGallery: { ...prefs.saveToGallery, private: !prefs.saveToGallery.private } })} />
    <ToggleRow icon="download" title="Groups" description="The same for photos and videos in groups" checked={prefs.saveToGallery.group} onClick={() => setPrefs({ saveToGallery: { ...prefs.saveToGallery, group: !prefs.saveToGallery.group } })} />
    <p className="settings-hint">Each file is saved once. This browser puts it in your downloads folder.</p>
    {asking && <ConfirmSheet title="Reset auto-download" message="Photos, videos and files go back to the sizes a new install has for mobile data, Wi-Fi and roaming." action="Reset" icon="refresh" danger={false} onConfirm={() => { setPrefs({ autoDownload: JSON.parse(JSON.stringify(autoDownloadDefaults)) }); setAsking(false); }} onClose={() => setAsking(false)} />}
  </>;
}
