import { useState } from "react";
import { t } from "../../i18n";
import { Icon } from "../Icon";
import { PeopleSkeleton, PersonCard, ScanPerson, usePeopleSearch } from "../Social/People";
import { useOnline } from "../../utils/useOnline";
import { useSocial } from "../Social/context";
import { isSupabaseChatMode } from "../../services/chatBackend";

/** Find people: opened from the chat list to start a chat with someone. */
export function NewMessageModal({ search, setSearch, onClose, onOpenProfile }: { search: string; setSearch: (value: string) => void; onClose: () => void; onOpenProfile: (userId: string) => void }) {
  const { people } = useSocial();
  const [scanning, setScanning] = useState(false);
  const { found, suggested, looking } = usePeopleSearch(search);
  const online = useOnline();
  const typed = Boolean(search.trim());
  const friends = [...people.values()].filter((person) => person.status === "connected").sort((a, b) => a.name.localeCompare(b.name));
  const group = (title: string, list: typeof found) => list.length > 0 && <section aria-label={title}><h2 className="tg-caption">{title}</h2>{list.map((person) => <PersonCard key={person.id} person={person} onOpen={onOpenProfile} />)}</section>;
  return <section className="find-people" aria-labelledby="new-message-title">
    <div className="find-bar">
      <button className="icon-button connection-search-back" type="button" aria-label={t("Back to chats")} onClick={onClose}><Icon name="back" /></button>
      <h1 id="new-message-title">{t("Find people")}</h1>
      <button type="button" className="icon-button" aria-label={t("Scan a profile code")} onClick={() => setScanning(true)}><Icon name="scan" /></button>
    </div>
    <div className="find-top"><label className="search-box modal-search is-big"><Icon name="search" size={22} /><input autoFocus type="search" value={search} aria-label={t("Search people")} placeholder={isSupabaseChatMode ? t("Search by name") : t("Name, @username or full email")} onChange={(event) => setSearch(event.target.value)} /></label></div>
    {typed ? <>
      {found.map((person) => <PersonCard key={person.id} person={person} onOpen={onOpenProfile} />)}
      {looking && <PeopleSkeleton />}
      {!found.length && !looking && <div className="so-empty"><span><Icon name="findPerson" size={34} /></span><strong>{online ? t("Nobody found") : t("You are offline")}</strong><p>{online ? t("Check the spelling, or scan the code on their profile.") : t("Nobody saved on this device matches. Try again when you are connected.")}</p></div>}
    </> : <>
      {group(t("Waiting for you"), suggested.filter((person) => person.status === "incoming"))}
      {group(t("People you may know"), suggested.filter((person) => person.status !== "incoming").slice(0, 30))}
      {group(t("Friends"), friends)}
      {!people.size && <div className="so-empty"><span><Icon name="findPerson" size={34} /></span><strong>{t("Nobody here yet")}</strong><p>{t("When another account signs in, you can find and request them here.")}</p></div>}
    </>}
    {scanning && <ScanPerson onOpen={onOpenProfile} onClose={() => setScanning(false)} />}
  </section>;
}
