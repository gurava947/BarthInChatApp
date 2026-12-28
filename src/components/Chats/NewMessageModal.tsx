import { useState } from "react";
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
      <button className="icon-button connection-search-back" type="button" aria-label="Back to chats" onClick={onClose}><Icon name="back" /></button>
      <h1 id="new-message-title">Find people</h1>
      <button type="button" className="icon-button" aria-label="Scan a profile code" onClick={() => setScanning(true)}><Icon name="scan" /></button>
    </div>
    <label className="search-box modal-search is-big"><Icon name="search" size={22} /><input autoFocus type="search" value={search} aria-label="Search people" placeholder={isSupabaseChatMode ? "Search by name" : "Name, @username or full email"} onChange={(event) => setSearch(event.target.value)} /></label>
    {typed ? <>
      {found.map((person) => <PersonCard key={person.id} person={person} onOpen={onOpenProfile} />)}
      {looking && <PeopleSkeleton />}
      {!found.length && !looking && <div className="so-empty"><span><Icon name="findPerson" size={34} /></span><strong>{online ? "Nobody found" : "You are offline"}</strong><p>{online ? "Check the spelling, or scan the code on their profile." : "Nobody saved on this device matches. Try again when you are connected."}</p></div>}
    </> : <>
      {group("Waiting for you", suggested.filter((person) => person.status === "incoming"))}
      {group("People you may know", suggested.filter((person) => person.status !== "incoming").slice(0, 30))}
      {group("Friends", friends)}
      {!people.size && <div className="so-empty"><span><Icon name="findPerson" size={34} /></span><strong>Nobody here yet</strong><p>When another account signs in, you can find and request them here.</p></div>}
    </>}
    {scanning && <ScanPerson onOpen={onOpenProfile} onClose={() => setScanning(false)} />}
  </section>;
}
