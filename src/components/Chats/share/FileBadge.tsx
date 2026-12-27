// How a file looks and what may be sent, shared by the messages and the page that sends them.
export const mostFiles = 10;
export const isPhoto = (file: { type: string }) => /^image\/(jpeg|png|webp)$/.test(file.type);
export const fileSize = (bytes: number) => bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
export const fileKind = (name: string) => {
  const ending = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ending === "pdf") return "pdf";
  if (/^docx?$/.test(ending)) return "word";
  if (/^(xlsx?|csv)$/.test(ending)) return "excel";
  if (/^pptx?$/.test(ending)) return "slides";
  if (ending === "zip") return "zip";
  return "file";
};

export function FileBadge({ name }: { name: string }) {
  const kind = fileKind(name);
  return <span className={`file-badge is-${kind}`} aria-hidden="true">{kind === "file" ? name.slice(name.lastIndexOf(".") + 1, name.lastIndexOf(".") + 5).toUpperCase() : { pdf: "PDF", word: "DOC", excel: "XLS", slides: "PPT", zip: "ZIP" }[kind]}</span>;
}
