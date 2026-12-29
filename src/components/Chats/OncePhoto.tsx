// A photo that can be opened one time. The chat has only this button; the photo itself is asked for when it is opened.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";
import { api } from "../../services/api";
import { useLayer } from "../../utils/layers";
import { shortText } from "../../utils/shortText";
import type { Message } from "../../types";

function OnceViewer({ url, caption, onClose }: { url: string; caption: string; onClose: () => void }) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  const [tries, setTries] = useState(0);
  useLayer(onClose);
  // Leaving the app closes it, so it does not stay behind in the list of open apps.
  useEffect(() => {
    const hide = () => { if (document.hidden) onClose(); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [onClose]);
  return createPortal(<div className="once-viewer" role="dialog" aria-modal="true" aria-label={t("View once photo")} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}>
    <header><span className="once-mark" aria-hidden="true">1</span><span>{t("View once")}</span><button type="button" aria-label={t("Close")} onClick={onClose}><Icon name="close" /></button></header>
    <div>
      {state === "loading" && <i className="busy-ring" role="status" aria-label={t("Loading")} />}
      {state === "failed"
        ? <p role="alert">{t("The photo did not load.")}<button type="button" onClick={() => { setState("loading"); setTries(tries + 1); }}>{t("Try again")}</button></p>
        : <img key={tries} src={tries ? `${url}&try=${tries}` : url} alt="" draggable={false} hidden={state !== "shown"} onLoad={() => setState("shown")} onError={() => setState("failed")} />}
    </div>
    {caption && <p className="once-caption">{caption}</p>}
    <small>{t("When you close this photo, you cannot open it again.")}</small>
  </div>, document.querySelector(".app-shell") ?? document.body);
}

export function OncePhoto({ message, me, opened }: { message: Message; me: string; opened: boolean }) {
  const [photo, setPhoto] = useState<{ url: string; caption: string } | null>(null);
  const [seen, setSeen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [close] = useState(() => () => setPhoto(null));
  const mine = message.author === "me";
  const over = opened || seen;
  const open = async () => {
    setBusy(true);
    setError("");
    try {
      setPhoto(await api.openOnce(me, message.id));
      setSeen(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("The photo could not be opened.")); }
    setBusy(false);
  };
  const label = over ? t("Opened") : mine ? t("Photo") : busy ? t("Opening…") : t("View photo");
  return <>
    <button type="button" className={`once-photo${over ? " is-over" : ""}`} disabled={mine || over || busy} onClick={() => void open()}>
      <span className="once-mark" aria-hidden="true">{over ? <Icon name="check" size={14} /> : "1"}</span>
      <span><strong>{label}</strong><small>{error ? shortText(error) : over ? t("View once photo") : mine ? t("Can be viewed once") : t("Opens one time")}</small></span>
    </button>
    {photo && <OnceViewer url={photo.url} caption={photo.caption} onClose={close} />}
  </>;
}
