import { useState } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import { formatLastActive } from "../../utils/presence";
import type { Chat } from "../../types";

export function ContactsPage({ contacts, showPresenceStatus, onOpenChat, onOpenCalls, onAdd, notify, onOpenProfile, onBack }: {
  contacts: Chat[];
  showPresenceStatus: boolean;
  onOpenChat: (chat: Chat) => void;
  onOpenCalls: () => void;
  onAdd: () => void;
  notify: (message: string) => void;
  onOpenProfile: (userId: string) => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [byName, setByName] = useState(false);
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
      <button type="button" className="icon-button" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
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
    <button className="icon-button new-chat-button contacts-add" type="button" aria-label="Add contact" onClick={onAdd}><Icon name="invite" /></button>
  </section>;
}
