import { useEffect, useState } from "react";
import { NewGroupSheet } from "../Chats/Dialogs";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import { formatLastActive } from "../../utils/presence";
import type { Chat } from "../../types";

export function ContactsPage({ contacts, showPresenceStatus, onOpenChat, onOpenCalls, onAdd, onCreateGroup, notify, onOpenProfile }: {
  contacts: Chat[];
  showPresenceStatus: boolean;
  onOpenChat: (chat: Chat) => void;
  onOpenCalls: () => void;
  onAdd: () => void;
  onCreateGroup: (name: string, memberIds: string[]) => void;
  notify: (message: string) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [byName, setByName] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  useEffect(() => {
    if (!fabOpen) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setFabOpen(false); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [fabOpen]);
  const needle = query.trim().toLowerCase();
  const seenAt = (chat: Chat) => chat.online ? Number.MAX_SAFE_INTEGER : Date.parse(chat.lastSeenAt ?? "") || 0;
  const people = contacts.filter((chat) => !chat.group && chat.name.toLowerCase().includes(needle))
    .sort((first, second) => byName ? first.name.localeCompare(second.name) : seenAt(second) - seenAt(first));
  const status = (chat: Chat) => !showPresenceStatus || chat.presenceHidden ? "last seen recently" : chat.online ? "online" : formatLastActive(chat.lastSeenAt);

  const invite = async () => {
    const link = window.location.origin;
    try {
      if (navigator.share) return await navigator.share({ title: "INChat", text: "Chat with me on INChat", url: link });
      await navigator.clipboard.writeText(link);
      notify("Invite link copied.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) notify(`Share this link: ${link}`);
    }
  };

  return <section className="page-section contacts-page">
    <div className="tg-head">
      <h1>Contacts</h1>
      <button type="button" className="icon-button" aria-pressed={byName} aria-label={byName ? "Sort by last seen" : "Sort by name"} title={byName ? "Sorted by name" : "Sorted by last seen"} onClick={() => setByName((value) => !value)}><Icon name="sort" /></button>
    </div>
    <label className="search-box"><Icon name="search" size={19} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search contacts" aria-label="Search contacts" /></label>
    {!needle && <div className="surface-card contacts-card">
      <button type="button" className="tg-row" onClick={() => void invite()}><Icon name="invite" size={20} /><span>Invite friends</span></button>
      <button type="button" className="tg-row" onClick={onOpenCalls}><Icon name="call" size={20} /><span>Recent calls</span></button>
    </div>}
    <p className="tg-caption">{byName ? "Sorted by name" : "Sorted by last seen"}</p>
    <div className="surface-card contacts-card">
      {people.map((contact) => <div className="contact-row" key={contact.id}>
        <ProfileAvatarButton userId={contact.id} name={contact.name} initials={contact.initials} bg={contact.bg} fg={contact.fg} online={showPresenceStatus && Boolean(contact.online)} onOpenProfile={onOpenProfile} />
        <button type="button" onClick={() => onOpenChat(contact)}><strong>{contact.name}</strong><small className={showPresenceStatus && contact.online ? "is-online" : ""}>{status(contact)}</small></button>
      </div>)}
      {!people.length && <p className="tg-empty">{needle ? "No contact matches that search." : "No contacts yet. Add someone with the button below."}</p>}
    </div>
    {fabOpen && <button type="button" className="fab-scrim" aria-label="Close menu" onClick={() => setFabOpen(false)} />}
    <div className={`fab-dial${fabOpen ? " is-open" : ""}`}>
      {fabOpen && <div className="fab-dial-menu" role="menu" aria-label="Add">
        <button type="button" role="menuitem" style={{ animationDelay: "40ms" }} onClick={() => { setFabOpen(false); setGroupOpen(true); }}><span className="fab-dial-label">New group</span><span className="fab-dial-icon is-group"><Icon name="group" size={21} /></span></button>
        <button type="button" role="menuitem" style={{ animationDelay: "0ms" }} onClick={() => { setFabOpen(false); onAdd(); }}><span className="fab-dial-label">New contact</span><span className="fab-dial-icon is-contact"><Icon name="invite" size={21} /></span></button>
      </div>}
      <button className="icon-button new-chat-button contacts-add" type="button" aria-label={fabOpen ? "Close add menu" : "Add contact or group"} aria-haspopup="menu" aria-expanded={fabOpen} onClick={() => setFabOpen((open) => !open)}><Icon name="plus" /></button>
    </div>
    {groupOpen && <NewGroupSheet contacts={contacts.filter((chat) => !chat.group)} onClose={() => setGroupOpen(false)} onCreate={(name, members) => { setGroupOpen(false); onCreateGroup(name, members); }} />}
  </section>;
}
