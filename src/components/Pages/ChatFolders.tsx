// Chats › Chat folders: which chats a folder shows, its icon and its colour.
import { useState } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { folderEmoji, folderEmojis, folderIcons, folderKinds, inFolder, putIn, takeOut } from "../../utils/folders";
import { groupsOn } from "../../utils/groupsOn";
import { nameColors, setPrefs, usePrefs, type ChatFolder } from "../../utils/prefs";
import type { Chat } from "../../types";
import { FolderLinkSection } from "./FolderLink";
import { ToggleRow } from "./SettingsSections";

/** Opened from the chat list. `chosen`: chats that go into the folder made here. */
export function FoldersSheet({ chats, chosen = [], onClose }: { chats: Chat[]; chosen?: string[]; onClose: () => void }) {
  return <Sheet title={t("Chat folders")} className="folders-sheet" onClose={onClose}><Folders chats={chats} chosen={chosen} /></Sheet>;
}

function Folders({ chats, chosen }: { chats: Chat[]; chosen: string[] }) {
  const { folders, folderTags } = usePrefs();
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [editingId, setEditingId] = useState("");
  const editing = folders.find((folder) => folder.id === editingId);
  const update = (folder: ChatFolder) => setPrefs({ folders: folders.map((item) => item.id === folder.id ? folder : item) });

  return <div className="appearance-block">
    <p className="settings-hint">{t("Folders appear as tabs above your chat list, on all your devices.")}</p>
    <ToggleRow icon="folder" title={t("Show folder tags")} description={t("A small label with the folder's name on each chat in the list")} checked={folderTags} onClick={() => setPrefs({ folderTags: !folderTags })} />
    <form className="settings-form" onSubmit={(event) => {
      event.preventDefault();
      const folder: ChatFolder = { id: crypto.randomUUID?.() ?? String(Date.now()), name: name.trim(), chatIds: chosen, ...(emoji ? { emoji } : {}) };
      setPrefs({ folders: [...folders, folder] });
      setName("");
      setEmoji("");
      setEditingId(folder.id);
    }}>
      <label>{t("New folder name")}<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
      <label>{t("Folder emoji (optional)")}<input value={emoji} maxLength={12} placeholder={t("For example 💼")} onChange={(event) => setEmoji(folderEmoji(event.target.value))} /></label>
      <button className="primary-button" type="submit" disabled={!name.trim()}>{t("Create folder")}</button>
    </form>
    {folders.map((folder) => {
      const count = chats.filter((chat) => inFolder(folder, chat)).length;
      return <button type="button" className="tg-row" key={folder.id} onClick={() => setEditingId(folder.id)}><span className="folder-mark" style={{ color: folder.color || undefined }}><Icon name={folder.icon ?? "folder"} size={20} /></span><span>{folder.emoji && <b className="folder-emoji">{folder.emoji} </b>}{folder.name}</span><small>{t(count === 1 ? "{count} chat" : "{count} chats", { count })}</small></button>;
    })}
    {editing && <Sheet title={editing.name} onClose={() => setEditingId("")}>
      <label className="folder-emoji-field">{t("Folder emoji")}<input value={editing.emoji ?? ""} maxLength={12} placeholder={t("Type or pick an emoji")} onChange={(event) => update({ ...editing, emoji: folderEmoji(event.target.value) || undefined })} /></label>
      <div className="folder-emoji-picks" role="group" aria-label={t("Folder emoji suggestions")}>{folderEmojis.map((icon) => <button type="button" key={icon} aria-label={t("Emoji: {emoji}", { emoji: icon })} aria-pressed={editing.emoji === icon} onClick={() => update({ ...editing, emoji: editing.emoji === icon ? undefined : icon })}>{icon}</button>)}</div>
      <div className="folder-icons" role="group" aria-label={t("Folder icon")} style={{ color: editing.color || undefined }}>{folderIcons.map((icon) => <button type="button" key={icon} aria-label={t("Icon: {name}", { name: icon })} aria-pressed={(editing.icon ?? "folder") === icon} onClick={() => update({ ...editing, icon })}><Icon name={icon} size={21} /></button>)}</div>
      <div className="accent-row" role="group" aria-label={t("Folder colour")}>
        {nameColors.map((color, index) => <button type="button" key={color} aria-label={t("Folder colour {number}", { number: index + 1 })} aria-pressed={editing.color === color} style={{ background: color }} onClick={() => update({ ...editing, color: editing.color === color ? "" : color })} />)}
      </div>
      <h3 className="settings-subheading">{t("Always include")}</h3>
      <div className="folder-kinds">{folderKinds.filter(([kind]) => groupsOn || kind !== "groups").map(([kind, label]) => {
        const on = Boolean(editing.kinds?.includes(kind));
        return <button type="button" key={kind} aria-pressed={on} onClick={() => update({ ...editing, kinds: on ? editing.kinds?.filter((item) => item !== kind) : [...editing.kinds ?? [], kind] })}>{t(label)}</button>;
      })}</div>
      <h3 className="settings-subheading">{t("Chats")}</h3>
      {chats.map((chat) => {
        const on = inFolder(editing, chat);
        return <label className="tg-row" key={chat.id}><span>{chat.name}{editing.without?.includes(chat.id) && <small className="folder-out"> {t("Kept out")}</small>}</span><input type="checkbox" checked={on} onChange={() => update(on ? takeOut(editing, chat.id) : putIn(editing, [chat.id]))} /></label>;
      })}
      {groupsOn && <FolderLinkSection folder={editing} chats={chats} onChange={update} />}
      <div className="tg-sheet-actions">
        <button type="button" className="is-danger" onClick={() => { setPrefs({ folders: folders.filter((folder) => folder.id !== editing.id) }); setEditingId(""); }}>{t("Delete folder")}</button>
        <button type="button" className="is-primary" onClick={() => setEditingId("")}>{t("Done")}</button>
      </div>
    </Sheet>}
  </div>;
}
