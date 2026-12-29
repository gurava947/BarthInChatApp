// Group info: its name and people, who its admins are and what each may do, and what everyone else may do.
import { useState } from "react";
import { t } from "../../i18n";
import { api } from "../../services/api";
import type { Chat, IconName } from "../../types";
import { mayIn, type GroupRight, type GroupRules } from "../../utils/groupRights";
import { initials } from "../../utils/initials";
import { MiniFace } from "../Avatar/MiniFace";
import { ToggleRow } from "../Form/Toggle";
import { Icon } from "../Icon";
import { ConfirmSheet, Sheet } from "./Dialogs";

const rights: [GroupRight, IconName, string, string][] = [
  ["info", "edit", "Change the name", "What the group is called"],
  ["add", "contact", "Add people", "From their own connections"],
  ["remove", "block", "Remove people", "Not the owner and not other admins"],
  ["delete", "delete", "Delete messages of others", "For everyone in the group"],
  ["rules", "shield", "Change what members may do", "Writing, photos, adding people"],
];
/** What a new admin may do until the owner chooses otherwise. */
const usual: GroupRight[] = ["info", "add", "remove", "delete"];
const memberRules: [keyof GroupRules, IconName, string, string][] = [
  ["write", "chat", "Write messages", "Off: only admins write"],
  ["media", "image", "Send photos and files", "Off: only admins send them, also voice messages and stickers"],
  ["add", "contact", "Add people", "Off: only admins who may add people"],
];

export function GroupSheet({ chat, me, contacts, run, onClose }: {
  chat: Chat;
  me: { id: string };
  contacts: Chat[];
  /** Does it, reads the chat again and says what went wrong. True when it worked. */
  run: (work: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(chat.name);
  const [page, setPage] = useState<"" | "add" | "rules" | "member">("");
  const [memberId, setMemberId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const group = chat.group!;
  const { members } = group;
  const mine = group.ownerId === me.id;
  const may = (right: GroupRight) => mayIn(group, me.id, right);
  const go = async (work: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    try { return await run(work); } finally { setBusy(false); }
  };
  const back = () => setPage("");

  if (page === "add") {
    const others = contacts.filter((contact) => !contact.group && !contact.blocked && !contact.unavailable && !members.some((member) => member.id === contact.id));
    return <Sheet title={t("Add people")} onClose={back}>
      {others.map((contact) => <label className="tg-row" key={contact.id}>
        <MiniFace id={contact.id} initials={contact.initials} className="tg-mini-avatar" />
        <span>{contact.name}</span>
        <input type="checkbox" checked={picked.includes(contact.id)} onChange={() => setPicked((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} />
      </label>)}
      {!others.length && <p className="tg-sheet-text">{t("Everyone you are connected with is already here.")}</p>}
      <p className="tg-hint">{t("They see only what is written after they join.")}</p>
      <div className="tg-sheet-actions">
        <button type="button" onClick={back}>{t("Cancel")}</button>
        <button type="button" className="is-primary" disabled={!picked.length || busy} onClick={() => void go(() => api.addToGroup(me.id, chat.id, picked)).then((done) => { if (done) { setPicked([]); back(); } })}>{t("Add")}</button>
      </div>
    </Sheet>;
  }
  if (page === "rules") return <Sheet title={t("What members may do")} className="group-sheet" onClose={back}>
    <p className="tg-sheet-text">{t("The owner and the admins may always write and send.")}</p>
    {memberRules.map(([rule, icon, title, hint]) => {
      const open = group.rules?.[rule] === "everyone";
      return <ToggleRow key={rule} icon={icon} title={t(title)} description={t(hint)} checked={open} onClick={() => void go(() => api.setGroupRules(me.id, chat.id, { [rule]: open ? "admins" : "everyone" }))} />;
    })}
  </Sheet>;
  const member = page === "member" ? members.find((one) => one.id === memberId) : undefined;
  if (member) {
    const has = member.admin;
    return <Sheet title={member.name} className="group-sheet" onClose={back}>
      <ToggleRow icon="shield" title={t("Admin")} description={t("May write and send at any time, and do what is on below")} checked={Boolean(has)} onClick={() => void go(() => has ? api.dropAdmin(me.id, chat.id, member.id) : api.setAdmin(me.id, chat.id, member.id, usual))} />
      {has && rights.map(([right, icon, title, hint]) => {
        const on = has.includes(right);
        return <ToggleRow key={right} icon={icon} title={t(title)} description={t(hint)} checked={on} onClick={() => void go(() => api.setAdmin(me.id, chat.id, member.id, on ? has.filter((one) => one !== right) : [...has, right]))} />;
      })}
      <div className="tg-sheet-actions"><button type="button" className="is-danger" disabled={busy} onClick={() => { setRemoving(member); back(); }}>{t("Remove from group")}</button></div>
    </Sheet>;
  }
  return <Sheet title={t("Group info")} className="group-sheet" onClose={onClose}>
    {may("info")
      ? <>
        <input className="tg-field" value={name} maxLength={60} aria-label={t("Group name")} onChange={(event) => setName(event.target.value)} />
        {name.trim() !== chat.name && <div className="tg-sheet-actions">
          <button type="button" onClick={() => setName(chat.name)}>{t("Cancel")}</button>
          <button type="button" className="is-primary" disabled={!name.trim() || busy} onClick={() => void go(() => api.renameGroup(me.id, chat.id, name.trim()))}>{t("Save name")}</button>
        </div>}
      </>
      : <p className="tg-sheet-text">{chat.name}</p>}
    {may("add") && <button type="button" className="tg-row" onClick={() => setPage("add")}><Icon name="contact" size={18} /><span>{t("Add people")}</span></button>}
    {may("rules") && <button type="button" className="tg-row" onClick={() => setPage("rules")}><Icon name="shield" size={18} /><span>{t("What members may do")}</span><Icon name="chevron" size={18} className="setting-chevron" /></button>}
    {mine && members.length > 1 && <p className="tg-hint">{t("Tap a person to make them an admin and choose what they may do.")}</p>}
    {members.map((one) => {
      const owner = one.id === group.ownerId;
      const inside = <>
        <MiniFace id={one.id} initials={initials(one.name)} className="tg-mini-avatar" />
        <span>{one.name}</span>
        {(owner || one.admin) && <small className="group-role">{owner ? t("Owner") : t("Admin")}</small>}
      </>;
      if (mine && !owner) return <button type="button" className="tg-row" key={one.id} onClick={() => { setMemberId(one.id); setPage("member"); }}>{inside}<Icon name="chevron" size={18} className="setting-chevron" /></button>;
      return <div className="tg-row" key={one.id}>{inside}{!mine && may("remove") && !owner && !one.admin && one.id !== me.id && <button type="button" className="icon-button" aria-label={t("Remove {name}", { name: one.name })} disabled={busy} onClick={() => setRemoving(one)}><Icon name="close" size={16} /></button>}</div>;
    })}
    {removing && <ConfirmSheet title={t("Remove from group")} message={t("Remove {name} from “{name2}”?", { name: removing.name, name2: chat.name })} action={t("Remove")} onClose={() => setRemoving(null)} onConfirm={() => void go(() => api.removeFromGroup(me.id, chat.id, removing.id))} />}
  </Sheet>;
}
