// Settings › Data and storage › Auto-download media: for each kind of network, how big a photo, video or file may be to load by itself, and which received photos are saved to the device.
import { groupsOn } from "../../utils/groupsOn";
import { useState } from "react";
import { t } from "../../i18n";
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
    <p className="settings-hint">{t("What loads by itself in a chat, by the network this device is on. Bigger files wait for a tap. Load photos automatically and Load videos automatically must be on for photos and videos to load by themselves.")}</p>
    {downloadNetworks.map(([network, title]) => <div className="auto-group" role="group" aria-label={t(title)} key={network}>
      <Heading>{t(title)}{now === network && <span className="now-tag">{t("now")}</span>}</Heading>
      {downloadKinds.map(([kind, label]) => <Choices key={kind} label={t(label)} value={limitFor(prefs.autoDownload, network, kind)} options={sizeChoices.map(([size, name]) => [size, t(name)] as const)} onChange={(size) => choose(network, kind, size)} />)}
    </div>)}
    <div className="storage-summary">
      <button className="danger-button" type="button" onClick={() => setAsking(true)}>{t("Reset auto-download settings")}</button>
    </div>
    <Heading>{t("Save to gallery")}</Heading>
    <ToggleRow icon="download" title={t("Private chats")} description={t("Photos and videos you receive are saved to this device when you open them")} checked={prefs.saveToGallery.private} onClick={() => setPrefs({ saveToGallery: { ...prefs.saveToGallery, private: !prefs.saveToGallery.private } })} />
    {groupsOn && <ToggleRow icon="download" title={t("Groups")} description={t("The same for photos and videos in groups")} checked={prefs.saveToGallery.group} onClick={() => setPrefs({ saveToGallery: { ...prefs.saveToGallery, group: !prefs.saveToGallery.group } })} />}
    <p className="settings-hint">{t("Each file is saved once. This browser puts it in your downloads folder.")}</p>
    {asking && <ConfirmSheet title={t("Reset auto-download")} message={t("Photos, videos and files go back to the sizes a new install has for mobile data, Wi-Fi and roaming.")} action={t("Reset")} icon="refresh" danger={false} onConfirm={() => { setPrefs({ autoDownload: JSON.parse(JSON.stringify(autoDownloadDefaults)) }); setAsking(false); }} onClose={() => setAsking(false)} />}
  </>;
}
