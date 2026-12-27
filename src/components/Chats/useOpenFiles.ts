// Files of encrypted chats are opened on this device when they are shown: until then a tiny blurred picture stands in.
import { useEffect, useState } from "react";
import { sealingNow } from "../../services/sealing";
import type { MediaFile } from "../../types";

const blank = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/** What each file needs: its lighter copy for the chat, the file itself, or nothing before a tap (documents). */
type Need = "small" | "whole" | "none";

export function useOpenFiles(files: MediaFile[], needOf: (file: MediaFile, place: number) => Need): MediaFile[] {
  const [ready, setReady] = useState<Record<string, string>>({});
  const wanted = files.map((file, place) => file.sealed ? `${file.id}:${needOf(file, place)}` : "").join("|");
  useEffect(() => {
    let live = true;
    files.forEach((file, place) => {
      const need = needOf(file, place);
      if (!file.sealed || need === "none" || (need === "small" && file.mimeType.startsWith("video/") && !file.sealed.small)) return;
      const name = `${file.id}:${need}`;
      void sealingNow()?.openFile(file, need === "small").then((url) => { if (live) setReady((shown) => shown[name] === url ? shown : { ...shown, [name]: url }); }, () => undefined);
    });
    return () => { live = false; };
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!wanted.replace(/\|/g, "")) return files;
  return files.map((file, place) => {
    if (!file.sealed) return file;
    const need = needOf(file, place);
    const url = ready[`${file.id}:${need}`];
    const stand = file.sealed.thumb ?? blank;
    if (need === "small" && file.mimeType.startsWith("video/")) return { ...file, url: "", still: url ?? stand };
    return { ...file, url: url ?? (file.mimeType.startsWith("image/") ? stand : ""), ...(file.mimeType.startsWith("video/") ? { still: stand } : {}) };
  });
}

/** Opens a document and hands it to the browser as a download. */
export async function saveSealed(file: MediaFile) {
  const url = await sealingNow()!.openFile(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
}
