// What another app shared into INChat: choose the chat it goes to.
import { t } from "../../i18n";
import { useState } from "react";
import { Sheet } from "./Dialogs";
import { Avatar } from "../Avatar/Avatar";
import { Icon } from "../Icon";
import type { Chat } from "../../types";

export type Shared = { text: string; files: File[] };

/** Reads what the service worker kept from a share, once, and forgets it. */
export async function takeShared(): Promise<Shared | null> {
  if (!("caches" in window)) return null;
  const cache = await caches.open("inchat-share");
  const note = await cache.match("/shared/note");
  if (!note) return null;
  const { text = "", files = [] } = await note.json() as { text?: string; files?: { path: string; name: string; type: string }[] };
  const found = await Promise.all(files.map(async (file) => {
    const answer = await cache.match(file.path);
    return answer ? new File([await answer.blob()], file.name, { type: file.type }) : null;
  }));
  await caches.delete("inchat-share");
  const ready = found.filter((file): file is File => Boolean(file));
  return text || ready.length ? { text, files: ready } : null;
}

export function ShareIntoSheet({ shared, chats, onPick, onClose }: { shared: Shared; chats: Chat[]; onPick: (chat: Chat) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = chats.filter((chat) => !needle || chat.name.toLowerCase().includes(needle));
  const what = shared.files.length ? t(shared.files.length === 1 ? (shared.text ? "{count} file and text" : "{count} file") : (shared.text ? "{count} files and text" : "{count} files"), { count: shared.files.length }) : t("Text");
  return <Sheet title={t("Send to…")} onClose={onClose} className="share-into">
    <p className="share-into-what"><Icon name="share" size={18} /><span><strong>{what}</strong>{shared.text && <small>{shared.text}</small>}</span></p>
    <label className="search-box"><Icon name="search" size={18} /><input type="search" value={query} placeholder={t("Search chats")} aria-label={t("Search chats")} onChange={(event) => setQuery(event.target.value)} autoFocus /></label>
    <div className="share-into-list">
      {shown.map((chat) => <button type="button" className="tg-row" key={chat.id} onClick={() => onPick(chat)}><Avatar id={chat.id} initials={chat.initials} /><span>{chat.name}</span></button>)}
      {!shown.length && <p className="tg-empty">{t("No chat matches that.")}</p>}
    </div>
  </Sheet>;
}
