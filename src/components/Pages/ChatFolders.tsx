// Settings › Chat folders: which chats a folder shows, its icon and its colour.
import { useState } from "react";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { folderIcons, folderKinds, inFolder, putIn, takeOut } from "../../utils/folders";
import { nameColors, setPrefs, usePrefs, type ChatFolder } from "../../utils/prefs";
import type { Chat } from "../../types";
import { FolderLinkSection } from "./FolderLink";

export function FolderSettings({ chats }: { chats: Chat[] }) {
  const { folders } = usePrefs();
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState("");
  const editing = folders.find((folder) => folder.id === editingId);
  const update = (folder: ChatFolder) => setPrefs({ folders: folders.map((item) => item.id === folder.id ? folder : item) });

  return <div className="appearance-block">
    <p className="settings-hint">Folders appear as tabs above your chat list, on all your devices.</p>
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
    {folders.map((folder) => {
      const count = chats.filter((chat) => inFolder(folder, chat)).length;
      return <button type="button" className="tg-row" key={folder.id} onClick={() => setEditingId(folder.id)}><span className="folder-mark" style={{ color: folder.color || undefined }}><Icon name={folder.icon ?? "folder"} size={20} /></span><span>{folder.name}</span><small>{count} {count === 1 ? "chat" : "chats"}</small></button>;
    })}
    {editing && <Sheet title={editing.name} onClose={() => setEditingId("")}>
      <div className="folder-icons" role="group" aria-label="Folder icon" style={{ color: editing.color || undefined }}>{folderIcons.map((icon) => <button type="button" key={icon} aria-label={`Icon: ${icon}`} aria-pressed={(editing.icon ?? "folder") === icon} onClick={() => update({ ...editing, icon })}><Icon name={icon} size={21} /></button>)}</div>
      <div className="accent-row" role="group" aria-label="Folder colour">
        {nameColors.map((color, index) => <button type="button" key={color} aria-label={`Folder colour ${index + 1}`} aria-pressed={editing.color === color} style={{ background: color }} onClick={() => update({ ...editing, color: editing.color === color ? "" : color })} />)}
      </div>
      <h3 className="settings-subheading">Always include</h3>
      <div className="folder-kinds">{folderKinds.map(([kind, label]) => {
        const on = Boolean(editing.kinds?.includes(kind));
        return <button type="button" key={kind} aria-pressed={on} onClick={() => update({ ...editing, kinds: on ? editing.kinds?.filter((item) => item !== kind) : [...editing.kinds ?? [], kind] })}>{label}</button>;
      })}</div>
      <h3 className="settings-subheading">Chats</h3>
      {chats.map((chat) => {
        const on = inFolder(editing, chat);
        return <label className="tg-row" key={chat.id}><span>{chat.name}{editing.without?.includes(chat.id) && <small className="folder-out"> Kept out</small>}</span><input type="checkbox" checked={on} onChange={() => update(on ? takeOut(editing, chat.id) : putIn(editing, [chat.id]))} /></label>;
      })}
      <FolderLinkSection folder={editing} chats={chats} onChange={update} />
      <div className="tg-sheet-actions">
        <button type="button" className="is-danger" onClick={() => { setPrefs({ folders: folders.filter((folder) => folder.id !== editing.id) }); setEditingId(""); }}>Delete folder</button>
        <button type="button" className="is-primary" onClick={() => setEditingId("")}>Done</button>
      </div>
    </Sheet>}
  </div>;
}
