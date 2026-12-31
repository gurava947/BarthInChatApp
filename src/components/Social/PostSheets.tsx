// The sheets that open from a post or reel: comments, share, save to collection, options and caption editing.
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { t } from "../../i18n";
import { Glyph, type GlyphName } from "./Glyph";
import { VideoStill } from "./VideoStill";
import { Face, FaceButton, ago, errorText, useSocial } from "./context";
import { api } from "../../services/api";
import { hasHiddenWord, saveExtras, toggleInList, useExtras } from "../../services/extras";
import { playSound, setPrefs, usePrefs } from "../../utils/prefs";
import { Caption, MentionHints } from "./Caption";
import { photoCopy } from "../../utils/speed";
import type { FeedComment, FeedPost } from "../../types";

type Kind = "comments" | "share" | "save" | "more" | "edit";
type Open = (post: FeedPost) => void;
const SheetContext = createContext<Record<Kind, Open> | null>(null);
export function usePostSheets() {
  const sheets = useContext(SheetContext);
  if (!sheets) throw new Error(t("Post sheets are not available here."));
  return sheets;
}

const emojis = ["❤️", "🙌", "🔥", "👏", "😢", "😍", "😮", "😂"];
const reportReasons = ["Spam", "Violence", "Scam or fraud", "Illegal adult content", "Copyright", "I don't like it", "Other"];
export const postLink = (id: string) => `${window.location.origin}/?post=${encodeURIComponent(id)}`;

export function copyText(text: string, notify: (message: string) => void, done = "Link copied.") {
  void (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("Copy is not available."))).then(() => notify(t(done)), () => notify(text));
}

export function PostSheets({ children }: { children: ReactNode }) {
  const { feed, openProfile } = useSocial();
  const [sheet, setSheet] = useState<{ kind: Kind; post: FeedPost } | null>(null);
  const opener = useMemo(() => Object.fromEntries((["comments", "share", "save", "more", "edit"] as Kind[])
    .map((kind) => [kind, (post: FeedPost) => setSheet({ kind, post })])) as Record<Kind, Open>, []);
  const close = () => setSheet(null);
  const post = sheet && (feed.find((item) => item.id === sheet.post.id) ?? sheet.post);
  const visit = (id: string) => { close(); openProfile(id); };
  return <SheetContext.Provider value={opener}>
    {children}
    {sheet && post && sheet.kind === "comments" && <CommentsSheet key={post.id} post={post} onClose={close} onVisit={visit} />}
    {sheet && post && sheet.kind === "share" && <ShareSheet key={post.id} post={post} onClose={close} />}
    {sheet && post && sheet.kind === "save" && <SaveSheet key={post.id} post={post} onClose={close} />}
    {sheet && post && sheet.kind === "more" && <MoreSheet key={post.id} post={post} onClose={close} onVisit={visit} onEdit={() => setSheet({ kind: "edit", post })} />}
    {sheet && post && sheet.kind === "edit" && <EditSheet key={post.id} post={post} onClose={close} />}
  </SheetContext.Provider>;
}

/** Marks a comment that the server has not taken yet. */
const goingId = "going:";

function CommentsSheet({ post, onClose, onVisit }: { post: FeedPost; onClose: () => void; onVisit: (id: string) => void }) {
  const { user, loadComments, comment, deleteComment, notify } = useSocial();
  const extras = useExtras();
  const [comments, setComments] = useState<FeedComment[] | null>(null);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<FeedComment | null>(null);
  const [removing, setRemoving] = useState<FeedComment | null>(null);
  useEffect(() => {
    let active = true;
    loadComments(post.id).then((items) => { if (active) setComments(items); })
      .catch((cause: unknown) => { if (active) { setComments([]); notify(errorText(cause, t("Could not load comments."))); } });
    return () => { active = false; };
  }, [post.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const words = text.trim();
    if (!words) return;
    // It stands in the list at once. When it is refused it goes, and its words come back to be sent again.
    const parentId = replyTo?.parentId ?? replyTo?.id ?? null;
    const own: FeedComment = { id: `${goingId}${crypto.randomUUID()}`, authorId: user.id, authorName: user.name, text: words, createdAt: new Date().toISOString(), parentId };
    setComments((current) => [...(current ?? []), own]);
    setText("");
    setReplyTo(null);
    try {
      const added = await comment(post.id, words, parentId);
      setComments((current) => (current ?? []).some((item) => item.id === added.id) ? current!.filter((item) => item.id !== own.id) : (current ?? []).map((item) => item.id === own.id ? added : item));
    } catch (cause) {
      setComments((current) => (current ?? []).filter((item) => item.id !== own.id));
      setText((now) => now || words);
      setReplyTo((now) => now ?? replyTo);
      notify(errorText(cause, t("Could not add your comment.")));
    }
  };
  /** It goes from the list at once, and comes back if the server refuses. */
  const remove = async (item: FeedComment) => {
    const before = comments;
    setComments((current) => (current ?? []).filter((other) => other.id !== item.id && other.parentId !== item.id));
    try {
      await deleteComment(post.id, item.id);
    } catch (cause) {
      setComments(before);
      notify(errorText(cause, t("Could not delete the comment.")));
    }
  };
  const shown = (comments ?? []).filter((item) => item.authorId === user.id || !extras.restricted.includes(item.authorId));
  const ids = new Set(shown.map((item) => item.id));
  const row = (item: FeedComment, reply = false) => <div className={`so-comment${reply ? " is-reply" : ""}`} key={item.id}>
    <FaceButton id={item.authorId} name={item.authorName} size={reply ? 26 : 34} onClick={() => onVisit(item.authorId)} />
    <div>
      <p><strong>{item.authorName}</strong> <time>{ago(item.createdAt)}{item.authorId === post.authorId ? t(" · Author") : ""}</time></p>
      {item.authorId !== user.id && hasHiddenWord(item.text, extras.hiddenWords)
        ? <p className="hidden-word-comment">{t("Hidden by your hidden words")}</p>
        : <p><Caption text={item.text} onLeave={onClose} /></p>}
      <button type="button" disabled={item.id.startsWith(goingId)} onClick={() => { setReplyTo(item); document.querySelector<HTMLInputElement>(".so-comment-form input")?.focus(); }}>{t("Reply")}</button>
      {(item.authorId === user.id || post.authorId === user.id) && <button type="button" disabled={item.id.startsWith(goingId)} onClick={() => setRemoving(item)}>{t("Delete")}</button>}
    </div>
  </div>;
  return <Sheet title={t("Comments")} onClose={onClose} className="so-sheet so-comments">
    <div className="so-comment-list">
      {comments === null && Array.from({ length: 5 }, (_, index) => <div className="so-comment is-loading" key={index}><span className="skeleton-block" /><span className="skeleton-block" /></div>)}
      {comments !== null && !shown.length && <div className="so-empty is-small"><strong>{t("No comments yet")}</strong><p>{t("Start the conversation.")}</p></div>}
      {shown.filter((item) => !item.parentId || !ids.has(item.parentId)).map((item) => <div key={item.id}>
        {row(item)}
        {shown.filter((reply) => reply.parentId === item.id).map((reply) => row(reply, true))}
      </div>)}
    </div>
    <div className="so-emoji-row" aria-label={t("Quick emojis")}>{emojis.map((emoji) => <button type="button" key={emoji} aria-label={t("Add {emoji}", { emoji })} onClick={() => setText((value) => (value + emoji).slice(0, 500))}>{emoji}</button>)}</div>
    {replyTo && <p className="so-reply-to">{t("Replying to")}{" "}{replyTo.authorName}<button type="button" aria-label={t("Cancel reply")} onClick={() => setReplyTo(null)}><Glyph name="close" size={14} /></button></p>}
    <MentionHints text={text} onPick={(value) => { setText(value.slice(0, 500)); document.querySelector<HTMLInputElement>(".so-comment-form input")?.focus(); }} />
    <form className="so-comment-form" onSubmit={(event) => void submit(event)}>
      <Face id={user.id} name={user.name} size={34} />
      <label><input value={text} maxLength={500} placeholder={comments?.length ? t("Join the conversation…") : t("What do you think of this?")} aria-label={t("Write a comment")} onChange={(event) => setText(event.target.value)} />
        {text.trim() && <button type="submit" aria-label={t("Send comment")}><Glyph name="send" size={18} filled /></button>}</label>
    </form>
    {removing && <ConfirmSheet title={t("Delete comment")} message={t("Delete this comment and its replies?")} action={t("Delete")} onClose={() => setRemoving(null)} onConfirm={() => void remove(removing)} />}
  </Sheet>;
}

const ShareTarget = memo(function ShareTarget({ id, name, picked, onPick }: { id: string; name: string; picked: boolean; onPick: (id: string) => void }) {
  return <button type="button" aria-label={t("Share with {name}", { name })} aria-pressed={picked} onClick={() => onPick(id)}>
    <span><Face id={id} name={name} size={64} />{picked && <i><Glyph name="check" size={14} /></i>}</span><small>{name}</small>
  </button>;
});

function ShareSheet({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const { chats, sharePost, notify } = useSocial();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const needle = query.trim().toLowerCase();
  const people = useMemo(() => chats.filter((chat) => !needle || chat.name.toLowerCase().includes(needle)), [chats, needle]);
  const pick = useCallback((id: string) => setPicked((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  // The sheet closes at the tap and the post goes out behind it, to every chosen chat at the same time.
  const send = () => {
    const ids = [...picked];
    const nameOf = (id: string) => chats.find((chat) => chat.id === id)?.name ?? t("chat");
    playSound("send");
    notify(ids.length === 1 ? t("Sent to {name}.", { name: nameOf(ids[0]) }) : t("Sent to {length} chats.", { length: ids.length }));
    onClose();
    void Promise.allSettled(ids.map((id) => sharePost(post.id, id))).then((results) => {
      const missed = ids.filter((_, index) => results[index].status === "rejected");
      if (missed.length) notify(missed.length === 1 ? t("Could not send to {name}.", { name: nameOf(missed[0]) }) : t("Could not send to {length} chats.", { length: missed.length }));
    });
  };
  const link = postLink(post.id);
  const copy = () => copyText(link, notify);
  const native = () => { if (navigator.share) void navigator.share({ title: "INChat", text: post.caption || t("{name} on INChat", { name: post.authorName }), url: link }).catch(() => undefined); else copy(); };
  return <Sheet title={t("Share")} onClose={onClose} className="so-sheet so-share">
    <label className="so-field"><Glyph name="search" size={18} /><input value={query} placeholder={t("Search")} aria-label={t("Search chats to share with")} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="so-share-grid">
      {people.map((chat) => <ShareTarget key={chat.id} id={chat.id} name={chat.name} picked={picked.has(chat.id)} onPick={pick} />)}
      {!people.length && <p className="so-hint">{chats.length ? t("No chat matches this search.") : t("Follow people and accept requests to share posts in a chat.")}</p>}
    </div>
    {picked.size > 0
      ? <button type="button" className="so-primary so-share-send" onClick={send}>{picked.size > 1 ? t("Send separately") : t("Send")}</button>
      : <div className="so-share-targets">
        <button type="button" onClick={copy}><span><Glyph name="link" /></span>{t("Copy link")}</button>
        <button type="button" onClick={native}><span><Glyph name="share" /></span>{t("Share to…")}</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer"><span><Glyph name="comment" /></span>{t("WhatsApp")}</a>
        <a href={`mailto:?subject=INChat&body=${encodeURIComponent(link)}`}><span><Glyph name="send" /></span>{t("Email")}</a>
        <a href={`sms:?&body=${encodeURIComponent(link)}`}><span><Glyph name="text" /></span>{t("SMS")}</a>
      </div>}
  </Sheet>;
}

export function Thumb({ post, size = 48 }: { post?: Pick<FeedPost, "media" | "caption">; size?: number }) {
  const type = post?.media?.mimeType ?? "";
  return <span className="so-thumb" style={{ width: size, height: size }} aria-hidden="true">
    {type.startsWith("image/") ? <img src={photoCopy(post!.media!.url, size)} alt="" loading="lazy" decoding="async" /> : post?.media && type.startsWith("video/") ? <VideoStill url={post.media.url} /> : <small>{post?.caption ?? ""}</small>}
  </span>;
}

function SaveSheet({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const { user, feed, react, notify } = useSocial();
  const extras = useExtras();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const fail = (cause: unknown) => notify(errorText(cause, t("Could not update the collection.")));
  const toggle = (id: string) => {
    const target = extras.collections.find((item) => item.id === id);
    if (!target) return;
    const added = !target.postIds.includes(post.id);
    saveExtras(user.id, { collections: extras.collections.map((item) => item.id !== id ? item : { ...item, postIds: added ? [post.id, ...item.postIds] : item.postIds.filter((other) => other !== post.id) }) })
      .then(() => notify(added ? t("Saved to {name}", { name: target.name }) : t("Removed from {name}", { name: target.name }))).catch(fail);
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      await saveExtras(user.id, { collections: [...extras.collections, { id, name: name.trim(), postIds: [post.id] }] });
      notify(t("Saved to {name}", { name: name.trim() }));
      onClose();
    } catch (cause) {
      fail(cause);
      setBusy(false);
    }
  };
  if (creating) return <Sheet key="new" title={t("New collection")} onClose={onClose} className="so-sheet so-new-collection">
    <form onSubmit={(event) => void create(event)}>
      <header><button type="button" onClick={() => setCreating(false)}>{t("Cancel")}</button><strong>{t("New collection")}</strong><button type="submit" disabled={busy || !name.trim()}>{t("Save")}</button></header>
      <Thumb post={post} size={118} />
      <label>{t("Collection name")}<input autoFocus value={name} maxLength={40} aria-label={t("Collection name")} onChange={(event) => setName(event.target.value)} /></label>
    </form>
  </Sheet>;
  return <Sheet key="list" title={t("Save to")} onClose={onClose} className="so-sheet so-save">
    <div className="so-save-row"><Thumb post={post} /><span><strong>{t("Saved")}</strong><small>{t("Private")}</small></span>
      <button type="button" className="so-icon" aria-label={post.saved ? t("Remove from saved") : t("Save")} onClick={() => { void react(post.id, "save", !post.saved).catch(fail); if (post.saved) onClose(); }}><Glyph name="save" filled={post.saved} /></button></div>
    <div className="so-section-head"><strong>{t("Collections")}</strong><button type="button" onClick={() => setCreating(true)}>{t("New collection")}</button></div>
    {extras.collections.map((item) => {
      const on = item.postIds.includes(post.id);
      return <button type="button" className="so-save-row" key={item.id} role="switch" aria-checked={on} onClick={() => toggle(item.id)}>
        <Thumb post={feed.find((other) => other.id === item.postIds[0])} /><span><strong>{item.name}</strong><small>{t("Private")}</small></span><i className={on ? "is-on" : ""}><Glyph name={on ? "check" : "plus"} size={15} /></i>
      </button>;
    })}
    {!extras.collections.length && <p className="so-hint">{t("Group the posts you save. Tap New collection to start.")}</p>}
  </Sheet>;
}

function MoreSheet({ post, onClose, onVisit, onEdit }: { post: FeedPost; onClose: () => void; onVisit: (id: string) => void; onEdit: () => void }) {
  const { user, admin, react, notify, deletePost, refresh } = useSocial();
  const [taking, setTaking] = useState(false);
  const extras = useExtras();
  const prefs = usePrefs();
  const [reporting, setReporting] = useState(false);
  const mine = post.authorId === user.id;
  const what = post.kind === "reel" ? "reel" : "post";
  const row = (glyph: GlyphName, label: string, onClick: () => void, extra: { danger?: boolean; on?: boolean; note?: string } = {}) =>
    <button type="button" className={`tg-row${extra.danger ? " is-danger" : ""}`} role={extra.on === undefined ? undefined : "switch"} aria-checked={extra.on} onClick={onClick}>
      <Glyph name={glyph} size={21} /><span>{label}</span>{extra.note && <small>{extra.note}</small>}
    </button>;
  const report = (reason: string) => {
    onClose();
    void api.report(user.id, `post:${post.id}`, reason, "").then(() => notify(t("Thanks for reporting. We'll review this {what}.", { what: t(what) }))).catch((cause: unknown) => notify(errorText(cause, t("Could not send the report."))));
  };
  const run = (action: "save" | "repost", active: boolean) => { onClose(); void react(post.id, action, active).catch((cause: unknown) => notify(errorText(cause))); };
  const takeAway = () => { onClose(); void api.admin.removePost(post.id).then(refresh).then(() => notify(t("Taken away."))).catch((cause: unknown) => notify(errorText(cause))); };
  if (taking) return <ConfirmSheet title={t("Take away")} message={t(post.kind === "reel" ? "This reel by {name} goes for good." : "This post by {name} goes for good.", { name: post.authorName })} action={t("Take away")} onConfirm={takeAway} onClose={onClose} />;
  return <Sheet title={reporting ? t("Why are you reporting this {what}?", { what: t(what) }) : post.kind === "reel" ? t("Reel options") : t("Post options")} onClose={onClose} className="so-sheet so-more">
    {reporting ? reportReasons.map((reason) => <button type="button" className="tg-row" key={reason} onClick={() => report(reason)}><span>{t(reason)}</span></button>) : <>
      <div className="so-more-top">
        <button type="button" onClick={() => run("save", !post.saved)}><span><Glyph name="save" filled={post.saved} /></span>{post.saved ? t("Unsave") : t("Save")}</button>
        <button type="button" onClick={() => run("repost", !post.reposted)}><span><Glyph name="repost" /></span>{post.reposted ? t("Undo repost") : t("Repost")}</button>
        <button type="button" onClick={() => { copyText(postLink(post.id), notify); onClose(); }}><span><Glyph name="link" /></span>{t("Copy link")}</button>
      </div>
      {mine && row("edit", t("Edit caption"), onEdit)}
      {!mine && row("heart", t("Interested"), () => { onClose(); void markInterest(user.id, post.id, true, notify); }, extras.interested.includes(post.id) ? { note: "✓" } : {})}
      {!mine && row("eyeOff", t("Not interested"), () => { onClose(); void markInterest(user.id, post.id, false, notify); })}
      {post.kind === "reel" && row("down", t("Auto scroll"), () => setPrefs({ reelsAutoScroll: !prefs.reelsAutoScroll }), { on: prefs.reelsAutoScroll, note: prefs.reelsAutoScroll ? t("On") : t("Off") })}
      {row("person", mine ? t("Your profile") : t("About this account"), () => onVisit(post.authorId))}
      {!mine && row("report", t("Report"), () => setReporting(true), { danger: true })}
      {admin && !mine && row("trash", t("Take away as admin"), () => setTaking(true), { danger: true })}
      {mine && row("trash", t("Delete"), () => { onClose(); void deletePost(post.id); }, { danger: true })}
    </>}
  </Sheet>;
}

export function markInterest(userId: string, postId: string, interested: boolean, notify: (message: string) => void) {
  return toggleInList(userId, interested ? "notInterested" : "interested", postId, false)
    .then(() => toggleInList(userId, interested ? "interested" : "notInterested", postId, true))
    .then(() => notify(interested ? t("We'll show more like this.") : t("Got it. This is hidden now.")))
    .catch((cause: unknown) => notify(errorText(cause, t("Could not save that."))));
}

function EditSheet({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const { updatePost, notify } = useSocial();
  const [caption, setCaption] = useState(post.caption);
  const [busy, setBusy] = useState(false);
  // The post shows the new caption at once.
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || (!post.media && !caption.trim())) return;
    setBusy(true);
    updatePost(post.id, caption.trim()).catch((cause: unknown) => notify(errorText(cause, t("Could not update this caption."))));
    onClose();
  };
  return <Sheet title={t("Edit caption")} onClose={onClose} className="so-sheet so-edit">
    <form onSubmit={submit}>
      <textarea className="tg-field" autoFocus rows={5} maxLength={2000} value={caption} aria-label={t("Caption")} placeholder={t("Write a caption…")} onChange={(event) => setCaption(event.target.value)} />
      <small className="so-hint">{caption.length}/2000</small>
      <button type="submit" className="so-primary" disabled={!post.media && !caption.trim()}>{t("Save changes")}</button>
    </form>
  </Sheet>;
}
