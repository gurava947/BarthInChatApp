// Notifications: what other people did with your posts, grouped by age, plus the alert settings.
import { t } from "../../i18n";
import { labels } from "../../i18n/labels";
import { MuteAll } from "../Layout/MessageAlerts";
import { useEffect, useState } from "react";
import { Glyph, type GlyphName } from "../Social/Glyph";
import { Face, FaceButton, FollowButton, ago, errorText, useSocial } from "../Social/context";
import { Thumb, usePostSheets } from "../Social/PostSheets";
import { PullToRefresh } from "../Social/usePull";
import { hasHiddenWord, useExtras } from "../../services/extras";
import { useLayer } from "../../utils/layers";
import { setPrefs, usePrefs, type NotificationKind, type NotificationPrefs } from "../../utils/prefs";
import type { NotificationItem } from "../../types";

const kindOf: Record<NotificationItem["type"], NotificationKind> = { like: "likes", repost: "reposts", comment: "comments", reply: "comments", mention: "comments", follow: "follows", accepted: "requests" };
type Group = NotificationItem & { others: NotificationItem[] };

/** Several likes or reposts of one post become a single line. */
function groupItems(items: NotificationItem[]): Group[] {
  const groups: Group[] = [];
  for (const item of items) {
    const same = (item.type === "like" || item.type === "repost") && groups.find((group) => group.type === item.type && group.postId === item.postId);
    if (same) same.others.push(item);
    else groups.push({ ...item, others: [] });
  }
  return groups;
}

const days = (value: string) => (Date.now() - Date.parse(value)) / 86_400_000;

export function NotificationsPage({ load, onBack, deviceAlerts, onToggleDeviceAlerts }: {
  load: () => Promise<NotificationItem[]>;
  onBack: () => void;
  deviceAlerts: boolean;
  onToggleDeviceAlerts: () => void;
}) {
  const { feed, requests, followState, answerRequest, openPosts, openReel, openProfile, notify } = useSocial();
  const sheets = usePostSheets();
  const extras = useExtras();
  const { notifications: prefs } = usePrefs();
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [view, setView] = useState<"list" | "settings" | "sleep">("list");
  const [showAll, setShowAll] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [problem, setProblem] = useState("");
  const reload = () => {
    setProblem("");
    return load().then(setItems).catch((cause: unknown) => {
      setProblem(errorText(cause, "Could not load notifications."));
      if (items) notify(errorText(cause, "Could not load notifications."));
    });
  };
  useEffect(() => { void reload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useLayer(() => setView(view === "sleep" ? "settings" : "list"), view !== "list");

  if (view !== "list") return <NotificationSettings view={view} onView={setView} deviceAlerts={deviceAlerts} onToggleDeviceAlerts={onToggleDeviceAlerts} />;

  const shown = groupItems((items ?? []).filter((item) => !prefs.off.includes(kindOf[item.type]) && !extras.restricted.includes(item.actorId)
    && !(item.text && hasHiddenWord(item.text, extras.hiddenWords)) && (!prefs.followedOnly || followState(item.actorId) === "following")));
  const sections = [
    { title: "Last 7 days", list: shown.filter((item) => days(item.createdAt) < 7) },
    { title: "Last 30 days", list: shown.filter((item) => days(item.createdAt) >= 7 && days(item.createdAt) < 30) },
    { title: "Older", list: shown.filter((item) => days(item.createdAt) >= 30) },
  ].filter((section) => section.list.length);
  const notFollowed = [...new Map((items ?? []).filter((item) => item.type === "follow" && followState(item.actorId) !== "following" && !hidden.includes(item.actorId)).map((item) => [item.actorId, item.actorName])).entries()];
  const open = (item: NotificationItem) => {
    if (!item.postId) return openProfile(item.actorId);
    if (item.postKind === "reel") openReel(item.postId);
    else openPosts("Post", [item.postId], item.postId);
  };
  const reply = (item: NotificationItem) => {
    const post = feed.find((entry) => entry.id === item.postId);
    if (post) sheets.comments(post); else open(item);
  };
  const sentence = (item: Group) => {
    const who = item.others.length === 0 ? <strong>{item.actorName}</strong>
      : item.others.length === 1 ? <><strong>{item.actorName}</strong> and <strong>{item.others[0].actorName}</strong></>
        : <><strong>{item.actorName}</strong>, <strong>{item.others[0].actorName}</strong> and {item.others.length - 1} other{item.others.length > 2 ? "s" : ""}</>;
    const what = item.postKind === "reel" ? "reel" : "post";
    return <>{who} {item.type === "like" ? `liked your ${what}.` : item.type === "repost" ? `reposted your ${what}.` : item.type === "comment" ? `commented: ${item.text}` : item.type === "reply" ? `replied to your comment: ${item.text}` : item.type === "mention" ? `mentioned you${item.text ? `: ${item.text}` : "."}` : item.type === "follow" ? t("connected with you.") : "accepted your request."}</>;
  };
  return <section className="so-page so-notifications" aria-label="Notifications">
    <header className="so-bar is-left">
      <button type="button" className="so-icon" aria-label="Back" onClick={onBack}><Glyph name="back" /></button>
      <h1>Notifications</h1>
      <button type="button" className="so-icon" aria-label="Notification settings" onClick={() => setView("settings")}><Glyph name="bell" /></button>
    </header>
    <PullToRefresh onRefresh={reload} />
    {items === null && problem && <div className="so-empty" role="alert"><strong>Notifications did not load</strong><p>{problem}</p><button type="button" className="so-quiet" onClick={() => void reload()}>Try again</button></div>}
    {items === null && !problem && Array.from({ length: 7 }, (_, index) => <div className="so-row is-loading" key={index}><span className="skeleton-block" /><span className="skeleton-block" /></div>)}
    {requests.length > 0 && <><h2 className="so-group-title">{labels.requests}</h2>{requests.map((request) => <div className="so-row" key={request.id}>
      <FaceButton id={request.senderId} name={request.senderName} size={46} />
      <button type="button" className="so-row-main" onClick={() => openProfile(request.senderId)}><span><strong>{request.senderName}</strong><small>wants to connect · {ago(request.createdAt)}</small></span></button>
      <button type="button" className="so-follow" onClick={() => void answerRequest(request.id, true)}>{labels.accept}</button>
      <button type="button" className="so-icon" aria-label={`Delete request from ${request.senderName}`} onClick={() => void answerRequest(request.id, false)}><Glyph name="close" size={16} /></button>
    </div>)}</>}
    {sections.map((section) => <div key={section.title}><h2 className="so-group-title">{section.title}</h2>
      {section.list.map((item) => <div className="so-notice" key={item.id}>
        <span className={`so-notice-faces${item.others.length ? " is-two" : ""}`}>
          <FaceButton id={item.actorId} name={item.actorName} size={item.others.length ? 34 : 46} />
          {item.others.length > 0 && <Face id={item.others[0].actorId} name={item.others[0].actorName} size={34} />}
          {item.type === "like" && <i><Glyph name="heart" size={11} filled /></i>}
        </span>
        <div><button type="button" className="so-notice-text" onClick={() => open(item)}>{sentence(item)} <time>{ago(item.createdAt)}</time></button>
          {(item.type === "comment" || item.type === "reply" || item.type === "mention") && <button type="button" className="so-notice-reply" onClick={() => reply(item)}>Reply</button>}</div>
        {item.type === "follow" ? <FollowButton id={item.actorId} name={item.actorName} /> : item.postId && <button type="button" className="so-notice-thumb" aria-label="Open the post" onClick={() => open(item)}><Thumb post={{ media: item.media, caption: item.caption ?? "" }} size={46} /></button>}
      </div>)}
    </div>)}
    {notFollowed.length > 0 && <>
      <h2 className="so-group-title">{t("Not connected back yet")}</h2>
      {notFollowed.slice(0, showAll ? undefined : 3).map(([id, name]) => <div className="so-row" key={id}>
        <FaceButton id={id} name={name} size={46} />
        <button type="button" className="so-row-main" onClick={() => openProfile(id)}><span><strong>{name}</strong></span></button>
        <FollowButton id={id} name={name} />
        <button type="button" className="so-icon" aria-label={`Hide ${name}`} onClick={() => setHidden((current) => [...current, id])}><Glyph name="close" size={16} /></button>
      </div>)}
      {notFollowed.length > 3 && !showAll && <button type="button" className="so-show-more" onClick={() => setShowAll(true)}>Show more<Glyph name="down" size={15} /></button>}
    </>}
    {items !== null && !shown.length && !requests.length && <div className="so-empty"><span><Glyph name="heart" size={34} /></span><strong>Activity on your posts</strong><p>When someone likes or comments on one of your posts, you'll see it here.</p></div>}
  </section>;
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: () => void }) {
  return <button type="button" className={`toggle${on ? " checked" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={onChange}><span /></button>;
}

const weekDays = ["S", "M", "T", "W", "T", "F", "S"];
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function NotificationSettings({ view, onView, deviceAlerts, onToggleDeviceAlerts }: { view: "settings" | "sleep"; onView: (view: "list" | "settings" | "sleep") => void; deviceAlerts: boolean; onToggleDeviceAlerts: () => void }) {
  const all = usePrefs();
  const prefs = all.notifications;
  const save = (change: Partial<NotificationPrefs>) => setPrefs({ notifications: { ...prefs, ...change } });
  const sleep = (change: Partial<NotificationPrefs["sleep"]>) => save({ sleep: { ...prefs.sleep, ...change } });
  const line = (title: string, detail: string, on: boolean, onChange: () => void) => <div className="so-setting"><span><strong>{title}</strong>{detail && <small>{detail}</small>}</span><Switch label={title} on={on} onChange={onChange} /></div>;
  const kind = (glyph: GlyphName, title: string, id: NotificationKind) => <div className="so-setting is-kind"><Glyph name={glyph} /><span>{title}</span><Switch label={title} on={!prefs.off.includes(id)} onChange={() => save({ off: prefs.off.includes(id) ? prefs.off.filter((item) => item !== id) : [...prefs.off, id] })} /></div>;
  const simple = (glyph: GlyphName, title: string, on: boolean, onChange: () => void) => <div className="so-setting is-kind"><Glyph name={glyph} /><span>{title}</span><Switch label={title} on={on} onChange={onChange} /></div>;
  return <section className="so-page so-notifications" aria-label="Notification settings">
    <header className="so-bar is-left">
      <button type="button" className="so-icon" aria-label="Back" onClick={() => onView(view === "sleep" ? "settings" : "list")}><Glyph name="back" /></button>
      <h1>{view === "sleep" ? "Sleep mode" : "Notifications"}</h1>
    </header>
    {view === "sleep" ? <>
      {line("Sleep mode", "Automatically pause notifications at night", prefs.sleep.on, () => sleep({ on: !prefs.sleep.on }))}
      <label className="so-setting"><span><strong>Start</strong></span><input type="time" value={prefs.sleep.start} disabled={!prefs.sleep.on} onChange={(event) => { if (event.target.value) sleep({ start: event.target.value }); }} /></label>
      <label className="so-setting"><span><strong>End</strong></span><input type="time" value={prefs.sleep.end} disabled={!prefs.sleep.on} onChange={(event) => { if (event.target.value) sleep({ end: event.target.value }); }} /></label>
      <p className="so-group-title">Days</p>
      <div className="so-days">{weekDays.map((letter, day) => <button type="button" key={dayNames[day]} aria-label={dayNames[day]} aria-pressed={prefs.sleep.days.includes(day)} disabled={!prefs.sleep.on} onClick={() => sleep({ days: prefs.sleep.days.includes(day) ? prefs.sleep.days.filter((item) => item !== day) : [...prefs.sleep.days, day] })}>{letter}</button>)}</div>
    </> : <>
      <button type="button" className="so-setting" onClick={() => onView("sleep")}><span><strong>Sleep mode</strong><small>{prefs.sleep.on ? `On · ${prefs.sleep.start} – ${prefs.sleep.end}` : "Automatically pause notifications at night"}</small></span><Glyph name="right" size={20} /></button>
      <MuteAll />
      {line("Messages only", "Only alerts about new messages and requests", prefs.messagesOnly, () => save({ messagesOnly: !prefs.messagesOnly }))}
      {line(t("Only from people you are connected with"), t("No alerts about anyone else"), prefs.followedOnly, () => save({ followedOnly: !prefs.followedOnly }))}
      <p className="so-group-title">Your content</p>
      {kind("heart", "Likes", "likes")}
      {kind("comment", "Comments and replies", "comments")}
      {kind("repost", "Reposts", "reposts")}
      <p className="so-group-title">Interactions with you</p>
      {kind("send", "Messages", "messages")}
      {simple("text", "Message preview", all.messagePreview, () => setPrefs({ messagePreview: !all.messagePreview }))}
      {simple("sound", "Message sound", all.messageSound, () => setPrefs({ messageSound: !all.messageSound }))}
      {simple("call", "Call ringtone", all.callSound, () => setPrefs({ callSound: !all.callSound }))}
      {kind("addUser", labels.requests, "requests")}
      {kind("users", t("New people in your circle"), "follows")}
      <p className="so-group-title">This device</p>
      {simple("bell", "Device alerts", deviceAlerts, onToggleDeviceAlerts)}
      {simple("comment", "Unread count on the app", all.badgeCount, () => setPrefs({ badgeCount: !all.badgeCount }))}
    </>}
  </section>;
}
