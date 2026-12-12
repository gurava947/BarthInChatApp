// Settings › Calls, Drafts, and Stickers and emoji.
import { useState } from "react";
import { Icon } from "../Icon";
import { Choices, Heading, SettingRow, ToggleRow } from "./SettingsSections";
import { ConfirmSheet } from "../Chats/Dialogs";
import { mineKey, readMine } from "../Chats/EmojiPanel";
import { quickReactions, setPrefs, usePrefs } from "../../utils/prefs";
import { deleteAllDrafts, deleteDraft, useDrafts } from "../../utils/drafts";
import { savingCallData } from "../../hooks/useCallSession";
import type { Chat } from "../../types";

/** Settings › Calls: data use, and which devices ring. */
export function CallSettings({ onDevices }: { onDevices: () => void }) {
  const prefs = usePrefs();
  const now = savingCallData();
  return <>
    <Heading>Use less data for calls</Heading>
    <Choices label="Use less data" value={prefs.callData} options={[["never", "Never"], ["mobile", "On mobile data"], ["always", "Always"]]} onChange={(callData) => setPrefs({ callData })} />
    <p className="settings-hint" role="status">{now ? "Calls on this connection now send and ask for less: smaller video at 15 frames a second, about 300 kbit/s, and 24 kbit/s sound." : "Calls on this connection use full quality."}</p>
    <Heading>Ringing</Heading>
    <SettingRow icon="devices" title="Ring for calls on each device" description="Choose in Devices which phones and computers ring" onClick={onDevices} />
  </>;
}

const when = (time: string) => new Date(time).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Settings › Drafts: text typed in a chat and not sent yet, kept on this device. */
export function DraftsSettings({ chats, onOpen }: { chats: Chat[]; onOpen: (chatId: string) => void }) {
  const drafts = useDrafts();
  const [asking, setAsking] = useState(false);
  const list = Object.entries(drafts).sort(([, a], [, b]) => b.at.localeCompare(a.at));
  return <>
    {!list.length && <p className="tg-empty">No drafts. Text you type in a chat and leave stays here until you send or delete it.</p>}
    {list.map(([chatId, draft]) => <div className="setting-row draft-row" key={chatId}>
      <button type="button" className="draft-open" onClick={() => onOpen(chatId)}>
        <span className="setting-icon"><Icon name="draft" size={19} /></span>
        <span className="setting-copy"><strong>{chats.find((chat) => chat.id === chatId)?.name ?? "Chat"}</strong><small>{draft.text.replace(/\s+/g, " ")}</small><small className="draft-time">{when(draft.at)}</small></span>
      </button>
      <button type="button" className="icon-button" aria-label="Delete draft" onClick={() => deleteDraft(chatId)}><Icon name="delete" size={19} /></button>
    </div>)}
    {list.length > 1 && <div className="storage-summary"><button className="danger-button" type="button" onClick={() => setAsking(true)}>Delete all {list.length} drafts</button></div>}
    <p className="settings-hint">Drafts are kept on this device only.</p>
    {asking && <ConfirmSheet title="Delete all drafts?" message="The unsent text in every chat goes away." action="Delete" onConfirm={() => { deleteAllDrafts(); setAsking(false); }} onClose={() => setAsking(false)} />}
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
    <ToggleRow icon="sticker" title="Large emoji" description="A message of one to three emoji is shown big, without a bubble" checked={prefs.bigEmoji} onClick={() => setPrefs({ bigEmoji: !prefs.bigEmoji })} />
    <ToggleRow icon="motion" title="Moving stickers" description="Stickers and emoji move in chats" checked={!still} onClick={() => setPrefs({ stillParts: still ? prefs.stillParts.filter((part) => part !== "stickers") : [...prefs.stillParts, "stickers"] })} />
    <Heading>Double tap reaction</Heading>
    <div className="quick-reactions" role="group" aria-label="Double tap reaction">{[...quickReactions, ""].map((emoji) => <button type="button" key={emoji} aria-label={emoji ? `React with ${emoji}` : "No reaction"} aria-pressed={prefs.quickReaction === emoji} onClick={() => setPrefs({ quickReaction: emoji })}>{emoji || "Off"}</button>)}</div>
    <Heading>Recently used emoji</Heading>
    {prefs.recentEmojis.length ? <>
      <div className="sticker-recent" aria-label="Recently used emoji">{prefs.recentEmojis.map((emoji) => <span key={emoji}>{emoji}</span>)}</div>
      <SettingRow icon="history" title="Clear recent emoji" description={`${prefs.recentEmojis.length} emoji on every device`} trailing={<span />} onClick={() => setPrefs({ recentEmojis: [] })} />
    </> : <p className="tg-empty">None yet.</p>}
    <Heading>My stickers</Heading>
    {mine.length ? <>
      <div className="sticker-mine-list">{mine.map((image, place) => <button type="button" key={place} aria-label={`Remove sticker ${place + 1}`} onClick={() => removeMine(mine.filter((_, index) => index !== place))}><img src={image} alt="" /><i><Icon name="close" size={13} /></i></button>)}</div>
      <p className="settings-hint">Tap a sticker to remove it. Make new ones from a photo in the chat sticker panel.</p>
    </> : <p className="tg-empty">Make stickers from your photos in a chat: emoji button › Stickers › Make one.</p>}
  </>;
}
