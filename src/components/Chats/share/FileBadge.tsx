// How a file looks and what may be sent, shared by the messages and the page that sends them.
import { t } from "../../../i18n";

export const mostFiles = 10;
/** A voice message or a round video has a made-up file name: it is called what it is. */
export const fileLabel = (name: string) => name.startsWith("voice-message-") ? t("Voice message") : name.startsWith("videonote-") ? t("Round video") : name.startsWith("sticker-") ? t("Sticker") : name;
export const isPhoto = (file: { type: string }) => /^image\/(jpeg|png|webp)$/.test(file.type);
export const fileSize = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
export const fileKind = (name: string) => {
  const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ending === "pdf") return "pdf";
  if (/^docx?$/.test(ending)) return "word";
  if (/^(xlsx?|csv)$/.test(ending)) return "excel";
  if (/^pptx?$/.test(ending)) return "slides";
  if (ending === "zip") return "zip";
  return "file";
};

/** A file's name on one line. Where it does not fit, the cut is before the ending, so ".pdf" is always seen. */
export function FileName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  // A dot that starts the name, or one followed by a long tail, starts no ending.
  const cut = dot > 0 && name.length - dot <= 8 ? dot : name.length;
  return <span className="file-name"><span>{name.slice(0, cut)}</span><span>{name.slice(cut)}</span></span>;
}

/** Words that end like a document's name, as a reply's quote of a file does. */
export const endsAsFile = (words: string) => /\S\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|rar|apk)$/i.test(words);

export function FileBadge({ name }: { name: string }) {
  const kind = fileKind(name);
  return <span className={`file-badge is-${kind}`} aria-hidden="true">{kind === "file" ? name.slice(name.lastIndexOf(".") + 1, name.lastIndexOf(".") + 5).toUpperCase() : { pdf: "PDF", word: "DOC", excel: "XLS", slides: "PPT", zip: "ZIP" }[kind]}</span>;
}
