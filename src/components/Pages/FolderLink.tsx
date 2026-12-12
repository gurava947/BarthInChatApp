// Chat folder invite links: share a folder's groups, and add a folder someone shared.
import { useEffect, useState } from "react";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import { getPrefs, setPrefs, type ChatFolder } from "../../utils/prefs";
import { folderIcons } from "../../utils/folders";
import type { Chat, FolderInvite } from "../../types";

const linkOf = (code: string) => `${window.location.origin}/?folder=${code}`;
const reason = (cause: unknown) => cause instanceof Error ? cause.message : "That did not work. Try again.";

/** In a folder's settings: make, share or delete its invite link. */
export function FolderLinkSection({ folder, chats, onChange }: { folder: ChatFolder; chats: Chat[]; onChange: (folder: ChatFolder) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const groups = chats.filter((chat) => chat.group?.kind === "group" && (folder.chatIds.includes(chat.id) || folder.kinds?.includes("groups")) && !folder.without?.includes(chat.id));
  const make = () => {
    setBusy(true);
    setNote("");
    void api.makeFolderLink({ name: folder.name, icon: folder.icon, color: folder.color, groupIds: groups.map((chat) => chat.id) })
      .then(({ code }) => onChange({ ...folder, link: code }), (cause: unknown) => setNote(reason(cause)))
      .finally(() => setBusy(false));
  };
  const remove = () => {
    if (!folder.link) return;
    setBusy(true);
    void api.deleteFolderLink(folder.link).catch(() => undefined).then(() => { onChange({ ...folder, link: undefined }); setNote("The link was deleted. It no longer works."); }).finally(() => setBusy(false));
  };
  const share = async () => {
    if (!folder.link) return;
    const url = linkOf(folder.link);
    try {
      if (navigator.share) await navigator.share({ title: folder.name, text: `Join my INChat folder “${folder.name}”`, url });
      else { await navigator.clipboard.writeText(url); setNote("Link copied."); }
    } catch { /* closed */ }
  };
  return <>
    <h3 className="settings-subheading">Invite link</h3>
    {folder.link
      ? <div className="folder-link">
        <code>{linkOf(folder.link)}</code>
        <div className="folder-link-actions">
          <button type="button" onClick={() => void navigator.clipboard?.writeText(linkOf(folder.link!)).then(() => setNote("Link copied."))}><Icon name="link" size={17} />Copy</button>
          <button type="button" onClick={() => void share()}><Icon name="share" size={17} />Share</button>
          <button type="button" className="is-danger" disabled={busy} onClick={remove}><Icon name="delete" size={17} />Delete link</button>
        </div>
      </div>
      : <button type="button" className="tg-row folder-link-make" disabled={busy || !groups.length} onClick={make}><Icon name="link" size={20} /><span>{groups.length ? `Share the ${groups.length} group${groups.length === 1 ? "" : "s"} in this folder` : "Add a group to share this folder"}</span></button>}
    <p className="settings-hint">People who open the link see the folder's groups and choose which to join. Single chats are not shared.</p>
    {note && <p className="settings-hint" role="status">{note}</p>}
  </>;
}

/** Opened from a folder link: shows its groups and adds the folder. */
export function FolderInviteSheet({ code, onClose, onJoined }: { code: string; onClose: () => void; onJoined: (message: string) => void }) {
  const [invite, setInvite] = useState<FolderInvite | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api.folderLink(code).then((found) => { setInvite(found); setChosen(new Set(found.groups.map((group) => group.id))); }, (cause: unknown) => setError(reason(cause)));
  }, [code]);
  const add = () => {
    if (!invite) return;
    setBusy(true);
    void api.joinFolderLink(code, [...chosen]).then(({ joined, groupIds }) => {
      const icon = folderIcons.includes(invite.icon as typeof folderIcons[number]) ? invite.icon as typeof folderIcons[number] : undefined;
      const { folders } = getPrefs();
      const same = folders.find((folder) => folder.name === invite.name);
      const next: ChatFolder = same ? { ...same, chatIds: [...new Set([...same.chatIds, ...groupIds])] } : { id: `folder-${Date.now()}`, name: invite.name, chatIds: groupIds, icon, color: invite.color || undefined };
      setPrefs({ folders: same ? folders.map((folder) => folder.id === same.id ? next : folder) : [...folders, next] });
      onJoined(joined.length ? `Folder “${invite.name}” added. You joined ${joined.length} group${joined.length === 1 ? "" : "s"}.` : `Folder “${invite.name}” added.`);
    }, (cause: unknown) => { setError(reason(cause)); setBusy(false); });
  };
  return <Sheet title={invite ? `Add folder “${invite.name}”` : "Folder link"} onClose={onClose} className="folder-invite">
    {!invite && !error && <p className="settings-hint" role="status">Opening the link…</p>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    {invite && <>
      <p className="folder-invite-head"><span className="folder-mark" style={{ color: invite.color || undefined }}><Icon name={(folderIcons.includes(invite.icon as typeof folderIcons[number]) ? invite.icon : "folder") as typeof folderIcons[number]} size={26} /></span><span>{invite.mine ? "Your own folder link." : `${invite.from} shared this folder with you.`}</span></p>
      {invite.groups.map((group) => <label className="tg-row" key={group.id}><span>{group.name}<small> · {group.members} member{group.members === 1 ? "" : "s"}{group.joined ? " · joined" : ""}</small></span><input type="checkbox" checked={chosen.has(group.id)} onChange={() => setChosen((now) => { const next = new Set(now); if (next.has(group.id)) next.delete(group.id); else next.add(group.id); return next; })} /></label>)}
      {!invite.groups.length && <p className="tg-empty">This folder has no groups to join any more.</p>}
      <div className="tg-sheet-actions"><button type="button" onClick={onClose}>Not now</button><button type="button" className="is-primary" disabled={busy || !chosen.size} onClick={add}>{busy ? "Adding…" : `Add folder${chosen.size ? ` and join ${chosen.size}` : ""}`}</button></div>
    </>}
  </Sheet>;
}
