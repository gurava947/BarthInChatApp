import { useState } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import { formatLastActive } from "../../utils/presence";
import { useNow } from "../../utils/useNow";
import { PhoneContacts } from "../Social/People";
import { useSocial } from "../Social/context";
import { inviteFriends } from "../../utils/invite";
import { t } from "../../i18n";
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
  const { username } = useSocial();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [byName, setByName] = useState(false);
  const needle = query.trim().toLowerCase();
  const seenAt = (chat: Chat) => chat.online ? Number.MAX_SAFE_INTEGER : Date.parse(chat.lastSeenAt ?? "") || 0;
  const people = contacts.filter((chat) => !chat.group && chat.name.toLowerCase().includes(needle))
    .sort((first, second) => byName ? first.name.localeCompare(second.name) : seenAt(second) - seenAt(first));
  const status = (chat: Chat) => !showPresenceStatus || chat.presenceHidden ? t("last seen recently") : chat.online ? t("online") : formatLastActive(chat.lastSeenAt, now, t);

  return <section className="page-section contacts-page">
    <div className="tg-head">
      <button type="button" className="icon-button" aria-label={t("Back")} onClick={onBack}><Icon name="back" /></button>
      <h1>{t("Contacts")}</h1>
      <button type="button" className="icon-button" aria-pressed={byName} aria-label={byName ? t("Sort by last seen") : t("Sort by name")} title={byName ? t("Sorted by name") : t("Sorted by last seen")} onClick={() => setByName((value) => !value)}><Icon name="sort" /></button>
    </div>
    <label className="search-box"><Icon name="search" size={19} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search contacts")} aria-label={t("Search contacts")} /></label>
    {!needle && <div className="surface-card contacts-card">
      <button type="button" className="tg-row" onClick={() => void inviteFriends(username, notify)}><Icon name="invite" size={20} /><span>{t("Invite friends")}</span></button>
      <button type="button" className="tg-row" onClick={onOpenCalls}><Icon name="call" size={20} /><span>{t("Recent calls")}</span></button>
    </div>}
    {!needle && <PhoneContacts onOpen={onOpenProfile} onInvite={() => void inviteFriends(username, notify)} />}
    <p className="tg-caption">{byName ? t("Sorted by name") : t("Sorted by last seen")}</p>
    <div className="surface-card contacts-card">
      {people.map((contact) => <div className="contact-row" key={contact.id}>
        <ProfileAvatarButton userId={contact.id} name={contact.name} initials={contact.initials} online={showPresenceStatus && Boolean(contact.online)} onOpenProfile={onOpenProfile} />
        <button type="button" onClick={() => onOpenChat(contact)}><strong>{contact.name}</strong><small className={showPresenceStatus && contact.online ? "is-online" : ""}>{status(contact)}</small></button>
      </div>)}
      {!people.length && <p className="tg-empty">{needle ? t("No contact matches that search.") : t("No contacts yet. Add someone with the button below.")}</p>}
    </div>
    <button className="icon-button new-chat-button contacts-add" type="button" aria-label={t("Add contact")} onClick={onAdd}><Icon name="invite" /></button>
  </section>;
}
