// Settings › Admin: only the account that runs INChat sees this page, and only it gets an answer from the server
// (server/admin.mjs). Chats of other people are not here, and there is no way to them.
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { api, type AdminCounts, type AdminPerson, type AdminReport } from "../../services/api";
import { getPrefs } from "../../utils/prefs";
import { dateText } from "../../utils/listTime";
import { initials } from "../../utils/initials";
import { photoCopy } from "../../utils/speed";
import { Avatar } from "../Avatar/Avatar";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { Icon } from "../Icon";
import { useSocial } from "../Social/context";

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : t("That did not work. Try again.");
const day = (time: string) => dateText(new Date(time), { day: "numeric", month: "short", year: "numeric" }, getPrefs().language);

type Question = { kind: "stop"; id: string; name: string } | { kind: "post"; id: string; name: string; what: "post" | "reel" };

export default function AdminPanel() {
  const { user, people: known, chats, openChat, openProfile, refresh, notify } = useSocial();
  const [counts, setCounts] = useState<AdminCounts | null>(null);
  const [reports, setReports] = useState<AdminReport[] | null>(null);
  const [people, setPeople] = useState<AdminPerson[]>([]);
  const [more, setMore] = useState(false);
  const [words, setWords] = useState("");
  const [chosen, setChosen] = useState<AdminPerson | null>(null);
  const [asking, setAsking] = useState<Question | null>(null);
  /** Whose chat opens as soon as it is there. */
  const [writing, setWriting] = useState("");
  const [error, setError] = useState("");
  // Only the answer to the newest search is shown.
  const turn = useRef(0);

  const readRest = useCallback(() => Promise.all([api.admin.overview().then(setCounts), api.admin.reports().then((answer) => setReports(answer.reports))])
    .catch((cause: unknown) => setError(errorText(cause))), []);
  const readPeople = useCallback((q: string, skip = 0) => {
    const mine = ++turn.current;
    return api.admin.people(q, skip).then((answer) => {
      if (mine !== turn.current) return;
      setPeople((shown) => skip ? [...shown, ...answer.people.filter((person) => !shown.some((other) => other.id === person.id))] : answer.people);
      setMore(answer.more);
    }).catch((cause: unknown) => { if (mine === turn.current) setError(errorText(cause)); });
  }, []);
  useEffect(() => { void readRest(); }, [readRest]);
  useEffect(() => {
    const timer = window.setTimeout(() => void readPeople(words), words ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [words, readPeople]);

  const work = (action: Promise<unknown>, done: string) => {
    setError("");
    return action.then(() => { notify(done); return Promise.all([readRest(), readPeople(words)]); }).catch((cause: unknown) => setError(errorText(cause)));
  };
  const setStopped = (id: string, stopped: boolean) => work(api.admin.setStopped(id, stopped), stopped ? t("Account stopped.") : t("The account can be used again."));
  const removePost = (id: string) => work(api.admin.removePost(id).then(refresh), t("Taken away."));
  const write = (id: string) => {
    setChosen(null);
    void api.admin.openChat(id).then(() => { setWriting(id); return refresh(); }).catch((cause: unknown) => setError(errorText(cause)));
  };
  // The chat has to be in the list before it can open.
  const ready = Boolean(writing) && chats.some((chat) => chat.id === writing);
  useEffect(() => { if (ready) { setWriting(""); openChat(writing); } }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const face = (id: string, name: string) => <Avatar id={id} initials={initials(name)} imageUrl={known.get(id)?.avatarUrl ?? ""} className="tg-mini-avatar" />;
  const tiles: [string, number | undefined][] = [
    [t("People"), counts?.people], [t("Here this week"), counts?.activePeople], [t("New this week"), counts?.newPeople],
    [t("Posts"), counts?.posts], [t("Reels"), counts?.reels], [t("Stopped"), counts?.stopped],
  ];
  return <div className="admin-panel">
    <p className="settings-hint">{t("Other people's chats cannot be opened here. Only this account sees this page.")}</p>
    <dl className="admin-counts">{tiles.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count ?? "–"}</dd></div>)}</dl>
    {error && <p className="feed-error" role="alert">{error}</p>}

    <h2 className="settings-subheading">{t("Reports")}{reports?.length ? ` · ${reports.length}` : ""}</h2>
    {reports && !reports.length && <p className="settings-hint">{t("Nothing is waiting.")}</p>}
    {reports?.map(({ id, reason, details, createdAt, reporter, target }) => <article className="admin-report" key={id}>
      <header><strong>{t(reason)}</strong><small>{day(createdAt)}</small></header>
      <p>{target.gone ? t("This is not there any more.") : target.kind === "person" ? t("About {name}", { name: target.name }) : t(target.kind === "reel" ? "A reel by {name}" : "A post by {name}", { name: target.name })}</p>
      {(target.media || target.text) && <div className="admin-report-post">
        {target.media && (target.media.mimeType.startsWith("video/") ? <video src={target.media.url} preload="metadata" muted playsInline /> : <img src={photoCopy(target.media.url, 160)} alt="" />)}
        {target.text && <span>{target.text}</span>}
      </div>}
      {details && <blockquote>{details}</blockquote>}
      <small>{t("Reported by {name}", { name: reporter.name || t("a deleted account") })}</small>
      <div className="admin-report-actions">
        {target.kind !== "person" && !target.gone && <button type="button" className="is-danger" onClick={() => setAsking({ kind: "post", id: target.id, name: target.name, what: target.kind === "reel" ? "reel" : "post" })}>{t("Take away")}</button>}
        {target.personId && target.personId !== user.id && !target.stopped && <button type="button" className="is-danger" onClick={() => setAsking({ kind: "stop", id: target.personId, name: target.name })}>{t("Stop account")}</button>}
        <button type="button" onClick={() => void work(api.admin.setHandled(id, true), t("Done"))}>{t("Done")}</button>
      </div>
    </article>)}

    <h2 className="settings-subheading">{t("People")}</h2>
    <label className="search-box"><Icon name="search" size={19} /><input type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder={t("Name or username")} aria-label={t("Search people")} /></label>
    {people.map((person) => <button type="button" className="setting-row setting-row-action" key={person.id} disabled={person.id === user.id} onClick={() => setChosen(person)}>
      {face(person.id, person.name)}
      <span className="setting-copy"><strong>{person.name}</strong><small>{[person.username && `@${person.username}`, t("since {date}", { date: day(person.createdAt) })].filter(Boolean).join(" · ")}</small></span>
      {person.stopped ? <em className="admin-stopped">{t("Stopped")}</em> : person.id === user.id ? <em className="admin-mark">{t("Admin")}</em> : <Icon name="chevron" size={18} className="setting-chevron" />}
    </button>)}
    {!people.length && words && <p className="settings-hint">{t("Nobody found.")}</p>}
    {more && <button type="button" className="tg-row" onClick={() => void readPeople(words, people.length)}><Icon name="down" size={20} /><span>{t("Show more")}</span></button>}

    {chosen && <Sheet title={chosen.name} onClose={() => setChosen(null)}>
      {!chosen.stopped && <button type="button" className="tg-row" onClick={() => write(chosen.id)}><Icon name="chat" size={20} /><span>{t("Send a message")}</span></button>}
      <button type="button" className="tg-row" onClick={() => { setChosen(null); openProfile(chosen.id); }}><Icon name="user" size={20} /><span>{t("View profile")}</span></button>
      {chosen.stopped
        ? <button type="button" className="tg-row" onClick={() => { setChosen(null); void setStopped(chosen.id, false); }}><Icon name="undo" size={20} /><span>{t("Let in again")}</span></button>
        : <button type="button" className="tg-row is-danger" onClick={() => { setChosen(null); setAsking({ kind: "stop", id: chosen.id, name: chosen.name }); }}><Icon name="block" size={20} /><span>{t("Stop account")}</span></button>}
    </Sheet>}
    {asking?.kind === "stop" && <ConfirmSheet icon="block" title={t("Stop account")} message={t("{name} is signed out everywhere and cannot use INChat until you let them in again. Nothing is deleted.", { name: asking.name })} action={t("Stop")} onConfirm={() => { setAsking(null); void setStopped(asking.id, true); }} onClose={() => setAsking(null)} />}
    {asking?.kind === "post" && <ConfirmSheet title={t("Take away")} message={t(asking.what === "reel" ? "This reel by {name} goes for good." : "This post by {name} goes for good.", { name: asking.name })} action={t("Take away")} onConfirm={() => { setAsking(null); void removePost(asking.id); }} onClose={() => setAsking(null)} />}
  </div>;
}
