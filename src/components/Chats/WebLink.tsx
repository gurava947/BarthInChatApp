// A link in a message. With "Open external links within the app" on, it opens in a window inside INChat when the site
// allows that, and in the browser when it does not. The site's answer comes from the server, which can read what the
// site says about being shown inside another page; a page cannot.
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { t } from "../../i18n";
import { api } from "../../services/api";
import { usePrefs } from "../../utils/prefs";
import { Icon } from "../Icon";
import { Sheet } from "./Dialogs";

const hostOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
};

/** Why a site stays in the browser, in words. */
const refusals: Record<string, string> = {
  "frame-options": "This site does not allow itself to be shown inside another app.",
  csp: "This site does not allow itself to be shown inside another app.",
  download: "This link downloads a file, so it opens in the browser.",
  mixed: "This site is not secure, so it opens in the browser.",
  unreachable: "INChat could not reach this site to open it here.",
  blocked: "This address cannot open inside INChat.",
  "not-web": "This address cannot open inside INChat.",
};

function LinkSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const insecure = url.startsWith("http:") && window.location.protocol === "https:";
  const [answer, setAnswer] = useState<{ embeddable: boolean; url: string; reason: string } | null>(insecure ? { embeddable: false, url, reason: "mixed" } : null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (insecure) return;
    let live = true;
    api.checkLink(url).then(
      (result) => { if (live) setAnswer({ embeddable: result.embeddable, url: result.url || url, reason: result.reason ?? "" }); },
      () => { if (live) setAnswer({ embeddable: false, url, reason: "unreachable" }); },
    );
    return () => { live = false; };
  }, [url, insecure]);
  const shown = answer?.url || url;
  const outside = () => { window.open(shown, "_blank", "noopener,noreferrer"); };
  const copy = () => {
    void navigator.clipboard?.writeText(shown).then(() => setNote(t("Link copied.")), () => setNote(shown));
  };
  return <Sheet title={hostOf(url)} className="link-sheet" onClose={onClose}>
    <div className="link-bar">
      <button type="button" onClick={outside}><Icon name="link" size={17} />{t("Open in browser")}</button>
      <button type="button" onClick={copy}><Icon name="copy" size={17} />{t("Copy link")}</button>
      {note && <small role="status">{note}</small>}
    </div>
    {!answer && <p className="link-note" role="status">{t("Opening {site}…", { site: hostOf(url) })}</p>}
    {answer?.embeddable && <iframe className="link-frame" title={hostOf(url)} src={shown} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" />}
    {answer && !answer.embeddable && <div className="link-refused" role="status">
      <span className="question-icon" aria-hidden="true"><Icon name="link" size={24} /></span>
      <strong>{hostOf(url)}</strong>
      <p>{t(refusals[answer.reason] ?? refusals.unreachable)}</p>
      <button type="button" className="primary-button" onClick={outside}>{t("Open in browser")}</button>
    </div>}
  </Sheet>;
}

export function WebLink({ href, children, className, sealed = false }: { href: string; children?: ReactNode; className?: string; /** From an encrypted chat: the server is not asked about it, so it opens in the browser. */ sealed?: boolean }) {
  const { openLinksInApp } = usePrefs();
  const [open, setOpen] = useState(false);
  const click = (event: MouseEvent) => {
    if (sealed || !openLinksInApp || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(true);
  };
  return <>
    <a className={className} href={href} target="_blank" rel="noreferrer noopener" onClick={click}>{children ?? href}</a>
    {open && <LinkSheet url={href} onClose={() => setOpen(false)} />}
  </>;
}
