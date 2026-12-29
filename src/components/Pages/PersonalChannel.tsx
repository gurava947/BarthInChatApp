// A personal channel: one link with a name, shown on the profile and set in Settings › My account.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import type { FormEvent } from "react";
import { Icon } from "../Icon";
import { WebLink } from "../Chats/WebLink";
import { api } from "../../services/api";
import type { User } from "../../types";

/** "example.org/page" from "https://www.example.org/page". */
export function shortLink(url: string) {
  try {
    const { hostname, pathname, search } = new URL(url);
    return hostname.replace(/^www\./, "") + (pathname === "/" ? "" : pathname) + search;
  } catch {
    return url;
  }
}

/** On a profile: the name and the link as one tap. */
export function ChannelLink({ title, url }: { title?: string; url?: string }) {
  if (!url) return null;
  return <p className="channel-link">
    <WebLink href={url} className="channel-open"><Icon name="link" size={18} /><span><b>{title || shortLink(url)}</b><small>{shortLink(url)}</small></span></WebLink>
  </p>;
}

/** Settings › My account › Personal channel. */
export function ChannelCard({ user }: { user: User }) {
  const [saved, setSaved] = useState({ title: "", url: "" });
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const show = (info: { channelTitle?: string; channelUrl?: string }) => {
    const now = { title: info.channelTitle ?? "", url: info.channelUrl ?? "" };
    setSaved(now);
    setTitle(now.title);
    setUrl(now.url);
  };
  useEffect(() => {
    let live = true;
    void api.profileInfo(user.id, user.id).then((info) => { if (live) show(info); }).catch(() => undefined);
    return () => { live = false; };
  }, [user.id]);
  const save = (next: { title: string; url: string }, done: string) => {
    setBusy(true);
    setStatus("");
    void api.saveProfile(user.id, { channelTitle: next.title.trim(), channelUrl: next.url.trim() })
      .then(() => api.profileInfo(user.id, user.id))
      .then((info) => { show(info); setStatus(done); })
      .catch((cause: unknown) => setStatus(cause instanceof Error ? cause.message : t("That could not be saved.")))
      .finally(() => setBusy(false));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save({ title, url }, url.trim() ? t("Saved. People who can see your bio see this link.") : t("Channel removed."));
  };
  const changed = title.trim() !== saved.title || url.trim() !== saved.url;
  return <section className="account-card channel-card">
    <header><Icon name="link" /><div><h2>{t("Personal channel")}</h2><p>{t("A name and a link on your profile: your channel, blog or page.")}</p></div></header>
    <form className="account-stack-form" onSubmit={submit}>
      <label className="account-field">
        <span className="account-field-top"><span>{t("Channel name")}</span><small>{title.length}/40</small></span>
        <span className="account-input-wrap"><input value={title} maxLength={40} placeholder={t("My channel")} aria-label={t("Channel name")} onChange={(event) => setTitle(event.target.value)} /></span>
      </label>
      <label className="account-field">
        <span className="account-field-top"><span>{t("Channel link")}</span></span>
        <span className="account-input-wrap"><input inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} maxLength={300} placeholder="https://example.com/my-channel" aria-label={t("Channel link")} onChange={(event) => setUrl(event.target.value)} /></span>
        <small className="account-hint">{t("Who sees it: Settings › Privacy and security › Bio.")}</small>
      </label>
      <button className="account-save is-wide" type="submit" disabled={busy || !changed}>{t("Save channel")}</button>
      {saved.url && <button className="soft-button" type="button" disabled={busy} onClick={() => save({ title: "", url: "" }, t("Channel removed."))}>{t("Remove channel")}</button>}
      {status && <p className="settings-hint" role="status">{status}</p>}
    </form>
  </section>;
}
