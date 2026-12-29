import { useRef, type ChangeEvent } from "react";
import { t } from "../../../i18n";
import { Icon } from "../../Icon";
import { documentTypes } from "../../../services/api";

export type AttachChoice = "camera" | "location" | "contact" | "poll" | "event";
const tiles = [
  ["gallery", "Gallery", "image", "#2d9cf0"],
  ["camera", "Camera", "camera", "#ff5a6e"],
  ["location", "Location", "location", "#16b981"],
  ["contact", "Contact", "user", "#f59f0b"],
  ["document", "Document", "document", "#8357f0"],
  ["audio", "Audio", "noiseSuppression", "#f2703a"],
  ["poll", "Poll", "poll", "#0fa8b5"],
  ["event", "Event", "event", "#e0559b"],
] as const;

/** Takes the keyboard's place under the writing box, so the chat stays in view. */
export function AttachTray({ files, onChoose, onFiles }: { /** Photos and files may go here. */ files: boolean; onChoose: (choice: AttachChoice) => void; onFiles: (files: File[], asDocument: boolean) => void }) {
  const gallery = useRef<HTMLInputElement>(null);
  const papers = useRef<HTMLInputElement>(null);
  const sounds = useRef<HTMLInputElement>(null);
  const take = (asDocument: boolean) => (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length) onFiles(files, asDocument);
  };
  return <div className="chat-tray attach-tray" role="group" aria-label={t("Attach")}>
    {tiles.filter(([id]) => files || !["gallery", "camera", "document", "audio"].includes(id)).map(([id, name, icon, colour], index) => <button type="button" key={id} style={{ "--tile": colour, animationDelay: `${index * 22}ms` } as React.CSSProperties} onClick={() => {
      if (id === "gallery") gallery.current?.click();
      else if (id === "document") papers.current?.click();
      else if (id === "audio") sounds.current?.click();
      else onChoose(id);
    }}><span><Icon name={icon} size={25} /></span>{t(name)}</button>)}
    <input ref={gallery} type="file" accept="image/*,video/*" multiple hidden onChange={take(false)} aria-label={t("Choose photos and videos")} />
    <input ref={papers} type="file" accept={documentTypes} multiple hidden onChange={take(true)} aria-label={t("Choose documents")} />
    <input ref={sounds} type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" multiple hidden onChange={take(true)} aria-label={t("Choose audio")} />
  </div>;
}
