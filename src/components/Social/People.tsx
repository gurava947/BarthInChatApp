// Finding people: the same card and the same button wherever someone can be found.
import { useEffect, useMemo, useState } from "react";
import { part } from "../../utils/part";
import { Icon } from "../Icon";
import { Face, useSocial } from "./context";
import { api, isSupabaseChatMode } from "../../services/api";
import { handle } from "../../utils/username";
import { usernameIn } from "../../utils/scan";
import type { DirectoryUser } from "../../types";
import { t } from "../../i18n";
import { ConfirmSheet } from "../Chats/Dialogs";
import { askAppForContacts, contactsWay, findContacts, pickContacts, takeContacts } from "../../utils/contacts";

const Scanner = part(() => import("../Form/Scanner").then((file) => file.Scanner));

/** Connect, Requested, Accept or Message: the next step with this person. The pill is as wide as its longest word from the start, so nothing in the row moves when the word changes. */
export function ConnectButton({ person }: { person: DirectoryUser }) {
  const { connect, answerRequest, openChat, requests } = useSocial();
  const [busy, setBusy] = useState(false);
  const request = requests.find((item) => item.senderId === person.id);
  const step = person.status === "connected" ? "message" : person.status === "outgoing" ? "requested" : request ? "accept" : "connect";
  const label = { message: "Message", requested: "Requested", accept: "Accept", connect: "Connect" }[step];
  const spoken = { message: "Message {name}", requested: "Requested {name}", accept: "Accept {name}", connect: "Connect {name}" }[step];
  const go = async () => {
    if (step === "message") { openChat(person.id); return; }
    if (busy || step === "requested") return;
    setBusy(true);
    try { await (step === "accept" ? answerRequest(request!.id, true) : connect(person.id)); } finally { setBusy(false); }
  };
  return <button type="button" className="connect-button" data-step={step} aria-busy={busy} disabled={step === "requested"} aria-label={t(spoken, { name: person.name })} onClick={() => void go()}>
    <span className="connect-widest" aria-hidden="true"><Icon name="check" size={16} />{t("Requested")}</span>
    <span key={step}>{step === "requested" && <Icon name="check" size={16} />}{t(label)}</span>
  </button>;
}

export function PersonCard({ person, onOpen }: { person: DirectoryUser; onOpen: (id: string) => void }) {
  const { requests, answerRequest } = useSocial();
  const request = person.status === "incoming" ? requests.find((item) => item.senderId === person.id) : undefined;
  const note = request ? t("Wants to connect") : person.status !== "connected" && person.contact ? t(person.contact === "mine" ? "In your contacts" : "Has you in their contacts") : person.mutual ? t(person.mutual === 1 ? "{count} friend in common" : "{count} friends in common", { count: person.mutual }) : "";
  return <article className="person-card">
    <button type="button" className="person-open" aria-label={t("Open {name}'s profile", { name: person.name })} onClick={() => onOpen(person.id)}>
      <span className={`person-face${person.online ? " is-online" : ""}`}><Face id={person.id} name={person.name} size={54} /></span>
      <span className="person-text"><strong>{person.name}</strong><small>{handle(person)}</small>{(note || person.online) && <em>{[person.online && t("Online"), note].filter(Boolean).join(" · ")}</em>}</span>
    </button>
    <ConnectButton person={person} />
    {request && <button type="button" className="icon-button" aria-label={t("Decline {name}", { name: person.name })} onClick={() => void answerRequest(request.id, false)}><Icon name="close" size={20} /></button>}
  </article>;
}

/** Everyone the words find, best first. A whole email address finds its owner, who decides whether it may. */
export function usePeopleSearch(query: string) {
  const { people } = useSocial();
  const needle = query.trim().toLocaleLowerCase().replace(/^@/, "");
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(needle);
  const [byEmail, setByEmail] = useState("");
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    setByEmail("");
    setLooking(email && !isSupabaseChatMode);
    if (!email || isSupabaseChatMode) return;
    let active = true;
    const timer = window.setTimeout(() => void api.findByEmail(needle).then(({ id }) => { if (active) setByEmail(id ?? ""); }).catch(() => undefined).finally(() => { if (active) setLooking(false); }), 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [needle, email]);
  const found = useMemo(() => {
    const place = (person: DirectoryUser) => {
      if (person.id === byEmail) return 0;
      const name = person.name.toLocaleLowerCase();
      const at = handle(person).toLocaleLowerCase().replace(/^@/, "");
      return at === needle || name === needle ? 1 : at.startsWith(needle) || name.startsWith(needle) ? 2 : name.split(/\s+/).some((part) => part.startsWith(needle)) ? 3 : name.includes(needle) || at.includes(needle) ? 4 : 9;
    };
    return [...people.values()].map((person) => ({ person, at: place(person) })).filter(({ at }) => at < 9)
      .sort((a, b) => a.at - b.at || (b.person.mutual ?? 0) - (a.person.mutual ?? 0) || a.person.name.localeCompare(b.person.name)).map(({ person }) => person);
  }, [people, needle, byEmail]);
  // Nothing typed yet: people who are waiting for an answer, then those from phone contacts, then people friends know.
  const suggested = useMemo(() => [...people.values()].filter((person) => person.status !== "connected")
    .sort((a, b) => Number(b.status === "incoming") - Number(a.status === "incoming") || Number(a.status === "outgoing") - Number(b.status === "outgoing") || Number(Boolean(b.contact)) - Number(Boolean(a.contact)) || (b.mutual ?? 0) - (a.mutual ?? 0) || a.name.localeCompare(b.name)), [people]);
  return { found: needle ? found : [], suggested, looking };
}

export const PeopleSkeleton = () => <div aria-hidden="true">{[0, 1, 2].map((row) => <div className="person-card is-empty" key={row}><i /><span><u /><u /></span></div>)}</div>;

/** Scanning the code on someone's profile opens that profile. */
export function ScanPerson({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const { people, user } = useSocial();
  return <Scanner title={t("Scan a profile code")} hint={t("Point the camera at someone’s INChat code. It is in their Settings.")} onClose={onClose} onFound={(text) => {
    const name = usernameIn(text);
    const person = name ? [...people.values()].find((item) => handle(item).replace(/^@/, "").toLowerCase() === name) : undefined;
    if (name && handle(user).replace(/^@/, "").toLowerCase() === name) return t("That is your own code.");
    if (!person) return name ? t("There is no account called @{name}.", { name }) : t("That is not an INChat profile code.");
    onClose();
    onOpen(person.id);
  }} />;
}

/** Asked before the contacts are read: what is compared, what is kept and who sees it. */
export function ContactsQuestion({ onAgree, onClose }: { onAgree: () => void; onClose: () => void }) {
  return <ConfirmSheet icon="contacts" danger={false} title={t("Find people from my contacts")} action={t("Continue")} onClose={onClose} onConfirm={onAgree}
    message={t("INChat compares the phone numbers and emails in your contacts with its accounts. Your contact list is not kept. INChat remembers who was found, and suggests you to them too.")} />;
}

/** Without a number on their profile, friends who only have this person's number cannot find them. */
function MyNumber() {
  const { user, phone: saved } = useSocial();
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "saved">("idle");
  const [error, setError] = useState("");
  if (isSupabaseChatMode) return null;
  if (state === "saved") return <p className="phone-contacts-note" role="status">{t("Saved. Friends who have your number can find you now.")}</p>;
  if (saved) return null;
  const save = async () => {
    setState("busy");
    setError("");
    try {
      await api.saveProfile(user.id, { phone: phone.trim() });
      setState("saved");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("That did not work."));
      setState("idle");
    }
  };
  return <form className="my-number" onSubmit={(event) => { event.preventDefault(); if (phone.trim()) void save(); }}>
    <label htmlFor="my-number"><strong>{t("Add your phone number")}</strong><small>{t("Friends who have it in their contacts can find you. The number itself is not shown.")}</small></label>
    <div><input id="my-number" type="tel" autoComplete="tel" maxLength={24} placeholder="+91 98765 43210" value={phone} onChange={(event) => setPhone(event.target.value)} /><button type="submit" disabled={state === "busy" || !phone.trim()} aria-busy={state === "busy"}>{t("Save")}</button></div>
    {error && <p role="alert">{error}</p>}
  </form>;
}

/** Finds people through the contacts of the phone, and lists those not connected yet. The server finds only those who let their email or number find them. */
export function PhoneContacts({ onOpen, onInvite }: { onOpen: (id: string) => void; onInvite?: () => void }) {
  const { people, user } = useSocial();
  const [found, setFound] = useState<string[] | null>(null);
  const [state, setState] = useState<"idle" | "busy">("idle");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const way = contactsWay();
  const search = async (read: () => Promise<{ emails: string[]; phones: string[] } | null>, all: boolean) => {
    setError("");
    try {
      const contacts = await read();
      if (!contacts) return;
      setState("busy");
      setFound(await findContacts(user.id, contacts, all));
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : t("Your contacts could not be read."));
    } finally {
      setState("idle");
    }
  };
  // The Android app has just come back with the answer.
  useEffect(() => {
    if (isSupabaseChatMode) return;
    const brought = takeContacts();
    if (brought === "refused") setError(t("Contacts were not allowed. You can allow them in the phone's Settings › Apps › INChat › Permissions."));
    else if (brought) void search(async () => brought, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (isSupabaseChatMode) return null;
  const list = [...people.values()].filter((person) => person.status !== "connected" && (person.contact || found?.includes(person.id)))
    .sort((a, b) => Number(b.contact !== "theirs") - Number(a.contact !== "theirs") || a.name.localeCompare(b.name));
  return <div className="phone-contacts">
    {way && <button type="button" className="so-row-main phone-contacts-open" onClick={() => { if (way === "app") setAsking(true); else void search(pickContacts, false); }} disabled={state === "busy"}>
      <span className="so-round"><Icon name="contacts" size={20} /></span>
      <span><strong>{t("Find people from my contacts")}</strong><small>{state === "busy" ? t("Looking…") : way === "app" ? t("See who you know on INChat") : t("Choose contacts on this phone. Only their email or number is checked.")}</small></span>
    </button>}
    {error && <p className="phone-contacts-note" role="alert">{error}</p>}
    {found && !found.length && <p className="phone-contacts-note" role="status">{t("None of these contacts can be found on INChat yet.")} {onInvite && <button type="button" className="hint-link" onClick={onInvite}>{t("Invite friends")}</button>}</p>}
    {found && found.length > 0 && !list.some((person) => found.includes(person.id)) && <p className="phone-contacts-note" role="status">{t("You are already connected with everyone who was found.")}</p>}
    <MyNumber />
    {list.length > 0 && <><div className="so-section-head"><strong>{t("People you may know")}</strong></div>{list.map((person) => <PersonCard key={person.id} person={person} onOpen={onOpen} />)}</>}
    {asking && <ContactsQuestion onClose={() => setAsking(false)} onAgree={askAppForContacts} />}
  </div>;
}
