import { groupsOn } from "../../utils/groupsOn";
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { Sheet } from "../Chats/Dialogs";
import { Icon } from "../Icon";
import { MiniFace } from "../Avatar/MiniFace";
import { useSocial } from "../Social/context";
import { Choices, SettingRow, ToggleRow } from "./SettingsSections";
import { api } from "../../services/api";
import { useLock } from "../../utils/lock";
import { useLocks } from "../../utils/locks";
import { setPrefs, usePrefs } from "../../utils/prefs";
import type { DirectoryUser, IconName, PrivacyChoice, PrivacyRule, PrivacySettings } from "../../types";
import { initials } from "../../utils/initials";

const names: Record<PrivacyChoice, string> = { everyone: "Everyone", contacts: "My contacts", common: "Friends of friends", nobody: "Nobody" };
const everyone: PrivacyChoice[] = ["everyone", "contacts", "nobody"];
const rules: { id: PrivacyRule; icon: IconName; title: string; ask: string; hint: string; choices: PrivacyChoice[] }[] = [
  { id: "lastSeen", icon: "eye", title: "Last seen and online", ask: "Who can see when I was last here?", hint: "You see it only from people who can see yours.", choices: everyone },
  { id: "photo", icon: "image", title: "Profile photo", ask: "Who can see my photo?", hint: "Everyone else sees your initials.", choices: everyone },
  { id: "bio", icon: "edit", title: "Bio", ask: "Who can see my bio?", hint: "Everyone else sees only your name and username.", choices: everyone },
  { id: "birthday", icon: "cake", title: "Birthday", ask: "Who can see my birthday?", hint: "Add your birthday in your profile.", choices: everyone },
  { id: "phone", icon: "phone", title: "Phone number", ask: "Who can see my phone number?", hint: "Add your number in your profile.", choices: everyone },
  { id: "forwards", icon: "forward", title: "Forwarded messages", ask: "Who can open my profile from a forwarded message?", hint: "Your name stays on the message. Only the way to your profile is closed.", choices: everyone },
  { id: "calls", icon: "call", title: "Calls", ask: "Who can call me?", hint: "Only people you are connected with, and the admin of INChat, can call you.", choices: ["contacts", "nobody"] },
  { id: "messages", icon: "chat", title: "New chats", ask: "Who can ask to chat with me?", hint: "People you are already connected with can always write.", choices: ["everyone", "common", "nobody"] },
  { id: "groups", icon: "group", title: "Groups", ask: "Who can add me to groups?", hint: "People can only add those they are connected with.", choices: ["contacts", "nobody"] },
  { id: "email", icon: "at", title: "Find me by email", ask: "Who can find me by typing my whole email?", hint: "Your email itself is never shown.", choices: ["everyone", "nobody"] },
  { id: "findByPhone", icon: "phone", title: "Find me by phone number", ask: "Who can find me from the contacts on their phone?", hint: "Your number itself is never shown. It is only used if you add it to your profile.", choices: ["everyone", "nobody"] },
];

/** Settings › Privacy and security. The server applies every rule here; the app only asks for them. */
/** The timer that new chats start with, in seconds (the same four as a chat's own menu). */
const deleteChoices: readonly (readonly [number, string])[] = [[0, "Off"], [86_400, "After 24 hours"], [604_800, "After 7 days"], [7_776_000, "After 90 days"]];

export function PrivacySection({ userId, privacy, showPresence, onPresence, onPrivacy, onError, onOpen }: {
  userId: string; privacy: PrivacySettings | null; showPresence: boolean; onPresence: () => void;
  onPrivacy: (privacy: PrivacySettings) => void; onError: (message: string) => void; onOpen: (section: "twoStep" | "passcode" | "locks" | "devices" | "blocked") => void;
}) {
  const lock = useLock();
  const locks = useLocks();
  const prefs = usePrefs();
  const [twoStep, setTwoStep] = useState("");
  const [open, setOpen] = useState<PrivacyRule | "">("");
  useEffect(() => { api.twoFactor().then((status) => setTwoStep(status.method ? "On" : "Off")).catch(() => undefined); }, []);
  const save = (next: PrivacySettings, change: Parameters<typeof api.savePrivacy>[1]) => {
    const before = privacy!;
    onPrivacy(next);
    onError("");
    api.savePrivacy(userId, change).then((saved) => onPrivacy(saved.privacy)).catch((cause: unknown) => {
      onPrivacy(before);
      onError(cause instanceof Error ? cause.message : t("Could not save this privacy setting."));
    });
  };
  const toggle = (key: "privateAccount" | "readReceipts" | "typing") => { if (privacy) save({ ...privacy, [key]: !privacy[key] }, { [key]: !privacy[key] }); };
  const rule = rules.find((item) => item.id === open);
  return <>
    <h2 className="settings-subheading">{t("Security")}</h2>
    <SettingRow icon="shield" title={t("Two-step sign-in")} description={t("A code from your phone after your password")} trailing={<em className="row-value">{t(twoStep)}</em>} onClick={() => onOpen("twoStep")} />
    <SettingRow icon="fingerprint" title={t("Passcode lock")} description={t("Lock INChat on this device")} trailing={<em className="row-value">{lock.on ? t("On") : t("Off")}</em>} onClick={() => onOpen("passcode")} />
    <SettingRow icon="lock" title={t("Chat and page locks")} description={t("Lock a single chat or page")} trailing={<em className="row-value">{locks.items.size || t("Off")}</em>} onClick={() => onOpen("locks")} />
    <SettingRow icon="devices" title={t("Devices")} description={t("Where your account is signed in")} onClick={() => onOpen("devices")} />
    <SettingRow icon="block" title={t("Blocked people")} description={t("They cannot write to you or call you")} onClick={() => onOpen("blocked")} />
    {privacy && <>
      <h2 className="settings-subheading">{t("Who can see or do this")}</h2>
      {rules.filter((item) => groupsOn || item.id !== "groups").map((item) => {
        const mine = privacy.who[item.id];
        const extra = [mine.always.length && `+${mine.always.length}`, mine.never.length && `−${mine.never.length}`].filter(Boolean).join(" ");
        return <SettingRow key={item.id} icon={item.icon} title={t(item.title)} description={`${t(names[mine.to])}${extra ? ` (${extra})` : ""}`} onClick={() => setOpen(item.id)} />;
      })}
      <h2 className="settings-subheading">{t("More")}</h2>
      <ToggleRow icon="lock" title={t("Private account")} description={t("Only people you are connected with see your posts")} checked={privacy.privateAccount} onClick={() => toggle("privateAccount")} />
      <ToggleRow icon="check" title={t("Read receipts")} description={t("If off, you also cannot see other people's")} checked={privacy.readReceipts} onClick={() => toggle("readReceipts")} />
      <ToggleRow icon="keyboard" title={t("Typing indicator")} description={t("Let others see when you are typing")} checked={privacy.typing} onClick={() => toggle("typing")} />
      <ToggleRow icon="eye" title={t("Show presence in my chats")} description={t("Show online status on this device")} checked={showPresence} onClick={onPresence} />
      <Choices label={t("Auto-delete messages")} value={prefs.autoDeleteDefault} options={deleteChoices.map(([seconds, name]) => [seconds, t(name)] as const)} onChange={(autoDeleteDefault) => setPrefs({ autoDeleteDefault })} />
      <p className="settings-hint">{t("Chats you start from now on begin with this timer. Chats you already have keep theirs; change one from its menu.")}</p>
    </>}
    {rule && privacy && <RuleSheet key={rule.id} rule={rule} value={privacy.who[rule.id]} onClose={() => setOpen("")} onSave={(value) => save({ ...privacy, who: { ...privacy.who, [rule.id]: value } }, { who: { [rule.id]: value } })} />}
  </>;
}

type Value = PrivacySettings["who"][PrivacyRule];
function RuleSheet({ rule, value, onSave, onClose }: { rule: typeof rules[number]; value: Value; onSave: (value: Value) => void; onClose: () => void }) {
  const { people } = useSocial();
  const [picking, setPicking] = useState<"always" | "never" | "">("");
  if (picking) return <PeoplePick title={picking === "always" ? t("Always allow") : t("Never allow")} people={[...people.values()]} chosen={value[picking]} onClose={() => setPicking("")} onDone={(ids) => {
    const other = picking === "always" ? "never" : "always";
    onSave({ ...value, [picking]: ids, [other]: value[other].filter((id) => !ids.includes(id)) } as Value);
    setPicking("");
  }} />;
  const who = (ids: string[]) => ids.map((id) => people.get(id)?.name).filter(Boolean).slice(0, 2).join(", ") + (ids.length > 2 ? ` ${t("and {count} more", { count: ids.length - 2 })}` : "");
  return <Sheet title={t(rule.title)} className="rule-sheet" onClose={onClose}>
    <p className="tg-sheet-text">{t(rule.ask)}</p>
    <div role="radiogroup" aria-label={t(rule.ask)}>{rule.choices.map((choice) => <button type="button" role="radio" aria-checked={value.to === choice} className="tg-row rule-choice" key={choice} onClick={() => onSave({ ...value, to: choice })}><i aria-hidden="true" /><span>{t(names[choice])}</span></button>)}</div>
    <p className="tg-hint">{t(rule.hint)}</p>
    <h2 className="tg-caption">{t("Except")}</h2>
    {value.to !== "everyone" && <button type="button" className="tg-row" onClick={() => setPicking("always")}><Icon name="invite" size={20} /><span>{t("Always allow")}</span><small>{who(value.always) || t("Nobody yet")}</small></button>}
    {value.to !== "nobody" && <button type="button" className="tg-row" onClick={() => setPicking("never")}><Icon name="block" size={20} /><span>{t("Never allow")}</span><small>{who(value.never) || t("Nobody yet")}</small></button>}
    <div className="tg-sheet-actions"><button type="button" className="is-primary" onClick={onClose}>{t("Done")}</button></div>
  </Sheet>;
}

function PeoplePick({ title, people, chosen, onDone, onClose }: { title: string; people: DirectoryUser[]; chosen: string[]; onDone: (ids: string[]) => void; onClose: () => void }) {
  const [ids, setIds] = useState(chosen);
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const order = (person: DirectoryUser) => chosen.includes(person.id) ? 0 : person.status === "connected" ? 1 : 2;
  const shown = people.filter((person) => `${person.name} ${person.username ?? ""}`.toLowerCase().includes(needle)).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).slice(0, 60);
  return <Sheet title={title} onClose={onClose}>
    <label className="search-box"><Icon name="search" size={18} /><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search people")} aria-label={t("Search people")} /></label>
    {shown.map((person) => <label className="people-pick-row" key={person.id}>
      <MiniFace id={person.id} initials={initials(person.name)} className="people-pick-avatar" />
      <span className="people-pick-name">{person.name}</span>
      <input type="checkbox" checked={ids.includes(person.id)} aria-label={person.name} onChange={(event) => setIds(event.target.checked ? [...ids, person.id] : ids.filter((id) => id !== person.id))} />
    </label>)}
    {!shown.length && <p className="tg-empty">{t("Nobody found.")}</p>}
    <div className="tg-sheet-actions"><button type="button" onClick={onClose}>{t("Cancel")}</button><button type="button" className="is-primary" onClick={() => onDone(ids)}>{t("Save")}</button></div>
  </Sheet>;
}
