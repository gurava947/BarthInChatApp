// Several photos of one post: a swipe to the side goes from one to the next, and the browser moves them by itself.
import { useRef, useState } from "react";
import { t } from "../../i18n";
import type { MediaFile } from "../../types";
import { photoCopy } from "../../utils/speed";

export function Gallery({ files, label }: { files: MediaFile[]; label: string }) {
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const onScroll = () => {
    const box = strip.current;
    if (box?.clientWidth) setAt(Math.max(0, Math.min(files.length - 1, Math.round(Math.abs(box.scrollLeft) / box.clientWidth))));
  };
  return <>
    <div className="so-gallery" ref={strip} onScroll={onScroll} role="group" aria-label={t("{label}, {count} photos", { label, count: files.length })} tabIndex={0}>
      {/* The next photo is made ready; the ones after it wait until they are near. */}
      {files.map((file, place) => <img key={file.id} src={photoCopy(file.url, 420)} alt={t("{label}, {place} of {total}", { label, place: place + 1, total: files.length })} loading={place <= at + 1 ? "eager" : "lazy"} decoding="async" draggable={false} />)}
    </div>
    <span className="so-gallery-count" aria-hidden="true">{at + 1}/{files.length}</span>
    <span className="so-gallery-dots" aria-hidden="true">{files.map((file, place) => <i key={file.id} className={place === at ? "is-on" : undefined} />)}</span>
  </>;
}
