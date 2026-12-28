import { t } from "../../i18n";
import { listTime } from "../../utils/listTime";
import { getPrefs } from "../../utils/prefs";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { CallEntry } from "../../types";

function CallRow({ entry, onCall, onDeleteCall, onOpenProfile }: {
  entry: CallEntry;
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onDeleteCall: (callId: number) => void;
  onOpenProfile: (userId: string) => void;
}) {
  const icon = entry.kind === "video" ? "video" : entry.direction === "incoming" ? "call" : "phone-out";
  const duration = entry.durationSeconds > 0
    ? ` · ${Math.floor(entry.durationSeconds / 60)}:${String(entry.durationSeconds % 60).padStart(2, "0")}`
    : "";
  const way = entry.direction === "incoming" ? t("Incoming") : t("Outgoing");
  const when = listTime(entry.createdAt, getPrefs().language, undefined, t("Yesterday"));
  const detail = `${way} ${t(entry.kind)} · ${t(entry.status)}${duration} · ${when}`;
  // One line: the icon already says voice or video, and a call that went through needs only which way it went.
  const short = `${entry.status === "completed" ? way : t(entry.status)}${duration} · ${when}`;
  const statusClass = entry.status === "missed" ? "call-row-missed" : entry.status === "completed" ? "call-row-completed" : "";
  return <article className={`call-row ${statusClass}`} data-call-id={entry.id}>
    <ProfileAvatarButton userId={entry.contactId} name={entry.name} initials={entry.initials} onOpenProfile={onOpenProfile} />
    <span className="call-copy"><strong>{entry.name}</strong><small><button className={`call-history-redial call-history-${entry.status}`} type="button" aria-label={t("Redial {kind} call with {name}", { kind: t(entry.kind), name: entry.name })} title={detail} onClick={() => onCall(entry.contactId, entry.kind)}><span className={`call-type status-${entry.status}`}><Icon name={icon} size={14} /></span><span className="call-detail">{short}</span></button></small></span>
    <span className="call-actions">
      <button className="icon-button call-action" type="button" aria-label={t("Start audio call with {name}", { name: entry.name })} title={t("Start audio call with {name}", { name: entry.name })} onClick={() => onCall(entry.contactId, "voice")}><Icon name="call" size={19} /></button>
      <button className="icon-button call-action video-call-action" type="button" aria-label={t("Start video call with {name}", { name: entry.name })} title={t("Start video call with {name}", { name: entry.name })} onClick={() => onCall(entry.contactId, "video")}><Icon name="video" size={19} /></button>
      {entry.status !== "ringing" && entry.status !== "active" && <button className="icon-button call-action delete-call-action" type="button" aria-label={t("Delete {kind} call history with {name}", { kind: t(entry.kind), name: entry.name })} title={t("Delete {kind} call history with {name}", { kind: t(entry.kind), name: entry.name })} onClick={() => onDeleteCall(entry.id)}><Icon name="delete" size={17} /></button>}
    </span>
  </article>;
}

export function CallsPage({ calls, onCall, onDeleteCall, onClearCallHistory, onOpenProfile, onBack }: {
  calls: CallEntry[];
  onCall: (contactId: string, kind: "voice" | "video") => void;
  onDeleteCall: (callId: number) => void;
  onClearCallHistory: () => void;
  onOpenProfile: (userId: string) => void;
  onBack: () => void;
}) {
  const canDeleteHistory = calls.some((entry) => entry.status !== "ringing" && entry.status !== "active");
  return <section className="page-section calls-page">
    <div className="calls-toolbar">
      <button className="icon-button" type="button" aria-label={t("Back")} onClick={onBack}><Icon name="back" /></button>
      <h1>{t("Recent calls")}</h1>
      {canDeleteHistory && <button className="call-history-clear" type="button" onClick={onClearCallHistory}><Icon name="delete" size={16} />{t("Clear all")}</button>}
    </div>
    <div className="call-list">
      {calls.map((entry) => <CallRow key={entry.id} entry={entry} onCall={onCall} onDeleteCall={onDeleteCall} onOpenProfile={onOpenProfile} />)}
      {calls.length === 0 && <div className="empty-call-history"><strong>{t("No recent calls")}</strong><span>{t("Your call history will appear here.")}</span></div>}
    </div>
  </section>;
}
