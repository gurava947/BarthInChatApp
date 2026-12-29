// Settings › Close friends and lists › Calls, and Stickers and emoji.
import { useState } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { Choices, Heading, SettingRow, ToggleRow } from "./SettingsSections";
import { mineKey, readMine } from "../Chats/EmojiPanel";
import { quickReactions, setPrefs, usePrefs } from "../../utils/prefs";
import { savingCallData } from "../../hooks/useCallSession";

/** Below the lists of people: how much a call may use, and which devices ring. */
export function CallSettings({ onDevices }: { onDevices: () => void }) {
  const prefs = usePrefs();
  const now = savingCallData();
  return <>
    <Heading>{t("Use less data for calls")}</Heading>
    <Choices label={t("Use less data")} value={prefs.callData} options={[["never", t("Never")], ["cellular", t("On mobile data")], ["always", t("Always")]]} onChange={(callData) => setPrefs({ callData })} />
    <p className="settings-hint" role="status">{now ? t("Calls on this connection now send and ask for less: smaller video at 15 frames a second, about 300 kbit/s, and 24 kbit/s sound.") : t("Calls on this connection use full quality.")}</p>
    <Heading>{t("Ringing")}</Heading>
    <SettingRow icon="devices" title={t("Ring for calls on each device")} description={t("Choose in Devices which phones and computers ring")} onClick={onDevices} />
  </>;
}

/** Settings › Stickers and emoji. */
export function StickerSettings() {
  const prefs = usePrefs();
  const [mine, setMine] = useState(readMine);
  const still = prefs.stillParts.includes("stickers");
  const removeMine = (next: string[]) => {
    if (next.length) localStorage.setItem(mineKey, JSON.stringify(next));
    else localStorage.removeItem(mineKey);
    setMine(next);
  };
  return <>
    <ToggleRow icon="sticker" title={t("Large emoji")} description={t("A message of one to three emoji is shown big, without a bubble")} checked={prefs.bigEmoji} onClick={() => setPrefs({ bigEmoji: !prefs.bigEmoji })} />
    <ToggleRow icon="motion" title={t("Moving stickers")} description={t("Stickers and emoji move in chats")} checked={!still} onClick={() => setPrefs({ stillParts: still ? prefs.stillParts.filter((part) => part !== "stickers") : [...prefs.stillParts, "stickers"] })} />
    <Heading>{t("Double tap reaction")}</Heading>
    <div className="quick-reactions" role="group" aria-label={t("Double tap reaction")}>{[...quickReactions, ""].map((emoji) => <button type="button" key={emoji} aria-label={emoji ? t("React with {emoji}", { emoji }) : t("No reaction")} aria-pressed={prefs.quickReaction === emoji} onClick={() => setPrefs({ quickReaction: emoji })}>{emoji || t("Off")}</button>)}</div>
    <Heading>{t("Recently used emoji")}</Heading>
    {prefs.recentEmojis.length ? <>
      <div className="sticker-recent" aria-label={t("Recently used emoji")}>{prefs.recentEmojis.map((emoji) => <span key={emoji}>{emoji}</span>)}</div>
      <SettingRow icon="history" title={t("Clear recent emoji")} description={t("{count} emoji on every device", { count: prefs.recentEmojis.length })} trailing={<span />} onClick={() => setPrefs({ recentEmojis: [] })} />
    </> : <p className="tg-empty">{t("None yet.")}</p>}
    <Heading>{t("My stickers")}</Heading>
    {mine.length ? <>
      <div className="sticker-mine-list">{mine.map((image, place) => <button type="button" key={place} aria-label={t("Remove sticker {number}", { number: place + 1 })} onClick={() => removeMine(mine.filter((_, index) => index !== place))}><img src={image} alt="" /><i><Icon name="close" size={13} /></i></button>)}</div>
      <p className="settings-hint">{t("Tap a sticker to remove it. Make new ones from a photo in the chat sticker panel.")}</p>
    </> : <p className="tg-empty">{t("Make stickers from your photos in a chat: emoji button › Stickers › Make one.")}</p>}
  </>;
}
