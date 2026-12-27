import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../Icon";
import { useLayer } from "../../../utils/layers";
import { buzz, getPrefs, setPrefs } from "../../../utils/prefs";
import { FileBadge, fileKind, fileSize, isPhoto, mostFiles } from "./FileBadge";
import { PhotoEditor } from "./PhotoEditor";

const isVisual = (file: File) => /^(image|video)\//.test(file.type);

/** A photo made ready to travel: HD keeps the detail, otherwise it is made small enough to arrive at once. Done once for each file. */
const prepared = [new WeakMap<File, Promise<File>>(), new WeakMap<File, Promise<File>>()];
export function readyPhoto(file: File, hd: boolean): Promise<File> {
  const known = prepared[Number(hd)];
  let job = known.get(file);
  if (!job) { job = shrinkPhoto(file, hd); known.set(file, job); }
  return job;
}
async function shrinkPhoto(file: File, hd: boolean): Promise<File> {
  if (!isPhoto(file)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const most = hd ? 4096 : 1600;
    const scale = Math.min(1, most / Math.max(bitmap.width, bitmap.height));
    if (hd && scale === 1) { bitmap.close(); return file; }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/webp";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, hd ? 0.92 : 0.82));
    if (!blob || blob.size >= file.size) return file;
    const ending = blob.type === "image/webp" ? ".webp" : blob.type === "image/jpeg" ? ".jpg" : ".png";
    return new File([blob], file.name.replace(/\.\w+$/, "") + ending, { type: blob.type });
  } catch {
    return file;
  }
}

/** Look over what is about to be sent: swipe through, edit, add a caption, choose HD. */
export function MediaReview({ files: first, to, asDocument = false, mayOnce = false, onSend, onClose }: {
  files: File[];
  to: string;
  asDocument?: boolean;
  /** Photos can be sent here so that they open one time. */
  mayOnce?: boolean;
  onSend: (files: File[], caption: string, once: boolean) => void;
  onClose: () => void;
}) {
  const [files, setFiles] = useState(() => first.slice(0, mostFiles));
  const [index, setIndex] = useState(0);
  const [caption, setCaption] = useState("");
  const [hd, setHd] = useState(() => getPrefs().hdPhotos);
  const [once, setOnce] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const swipe = useRef<number | null>(null);
  const made = useRef(new Map<File, string>());
  const mounted = useRef(true);
  const links = files.map((file) => {
    const link = made.current.get(file) ?? URL.createObjectURL(file);
    made.current.set(file, link);
    return link;
  });
  useLayer(() => editing ? setEditing(false) : onClose());
  useEffect(() => {
    const pictures = made.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.setTimeout(() => { if (!mounted.current) pictures.forEach((link) => URL.revokeObjectURL(link)); }, 1000);
    };
  }, []);
  const at = Math.min(index, files.length - 1);
  const file = files[at];
  const round = files.length === 1 && file.name.startsWith("videonote-");
  const canOnce = mayOnce && !asDocument && files.every(isPhoto);
  const remove = (position: number) => {
    if (files.length === 1) return onClose();
    setFiles((all) => all.filter((_, place) => place !== position));
    setIndex((place) => Math.max(0, place > position || place === files.length - 1 ? place - 1 : place));
  };
  // The photos are made ready while they are looked at, one after the other, so that Send does not have to wait for it.
  useEffect(() => {
    if (asDocument) return;
    let live = true;
    void (async () => { for (const item of files) { if (!live) return; await readyPhoto(item, hd); } })();
    return () => { live = false; };
  }, [files, hd, asDocument]);
  // A chosen photo is held and pulled to its place in the row; with a mouse it is pulled at once.
  const pull = useRef<{ file: File; x: number; timer: number; on: boolean } | null>(null);
  const [pulled, setPulled] = useState<File | null>(null);
  const skipClick = useRef(false);
  const letGo = () => {
    if (pull.current) { window.clearTimeout(pull.current.timer); skipClick.current = pull.current.on; }
    pull.current = null;
    setPulled(null);
  };
  const lift = (event: ReactPointerEvent, item: File) => {
    skipClick.current = false;
    if (event.button !== 0 || files.length < 2) return;
    const start = () => { if (!pull.current) return; pull.current.on = true; setPulled(item); if (event.pointerType !== "mouse") buzz(12); };
    pull.current = { file: item, x: event.clientX, on: false, timer: event.pointerType === "mouse" ? 0 : window.setTimeout(start, 260) };
  };
  const drag = (event: ReactPointerEvent) => {
    const held = pull.current;
    if (!held) return;
    if (!held.on) {
      if (Math.abs(event.clientX - held.x) < 8) return;
      if (event.pointerType !== "mouse") return letGo();
      held.on = true;
      setPulled(held.file);
    }
    const over = document.elementsFromPoint(event.clientX, event.clientY).find((element) => element instanceof HTMLElement && element.dataset.place !== undefined) as HTMLElement | undefined;
    const to = over ? Number(over.dataset.place) : -1;
    const from = files.indexOf(held.file);
    if (to < 0 || to === from) return;
    const shown = files[at];
    const next = files.filter((item) => item !== held.file);
    next.splice(to, 0, held.file);
    setFiles(next);
    setIndex(next.indexOf(shown));
  };
  useEffect(() => {
    if (!pulled) return;
    const hold = (event: TouchEvent) => event.preventDefault();
    window.addEventListener("touchmove", hold, { passive: false });
    window.addEventListener("pointerup", letGo);
    window.addEventListener("pointercancel", letGo);
    return () => { window.removeEventListener("touchmove", hold); window.removeEventListener("pointerup", letGo); window.removeEventListener("pointercancel", letGo); };
  }, [pulled]);
  const send = async () => {
    if (busy) return;
    setBusy(true);
    const ready = asDocument ? files : await Promise.all(files.map((item) => readyPhoto(item, hd)));
    onSend(ready, caption.trim(), canOnce && once);
  };

  return createPortal(<div className={`media-review${round ? " is-round" : ""}`} role="dialog" aria-modal="true" aria-label={`Send to ${to}`} onTouchStart={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
    {editing ? <PhotoEditor file={file} onCancel={() => setEditing(false)} onDone={(edited) => { setFiles((all) => all.map((item, place) => place === at ? edited : item)); setEditing(false); }} /> : <>
      <header>
        <button type="button" className="round-button" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        <span className="media-review-count">{files.length > 1 ? `${at + 1} of ${files.length}` : ""}</span>
        {!asDocument && files.some(isPhoto) && <button type="button" className="hd-button" aria-pressed={hd} title={hd ? "Photos go in full quality" : "Photos go in normal quality"} onClick={() => { setHd(!hd); setPrefs({ hdPhotos: !hd }); }}>HD</button>}
        {!asDocument && isPhoto(file) && <button type="button" className="round-button" aria-label="Edit photo" onClick={() => setEditing(true)}><Icon name="edit" /></button>}
        <button type="button" className="round-button" aria-label="Remove" onClick={() => remove(at)}><Icon name="delete" /></button>
      </header>
      <div className="media-review-stage" onTouchStart={(event) => { swipe.current = event.touches[0].clientX; }} onTouchEnd={(event) => {
        const moved = swipe.current === null ? 0 : event.changedTouches[0].clientX - swipe.current;
        swipe.current = null;
        if (Math.abs(moved) > 60) setIndex(Math.max(0, Math.min(files.length - 1, at + (moved < 0 ? 1 : -1))));
      }}>
        {!asDocument && file.type.startsWith("image/") ? <img key={links[at]} src={links[at]} alt={file.name} />
          : !asDocument && file.type.startsWith("video/") ? <video key={links[at]} src={links[at]} controls={!round} autoPlay={round} loop={round} playsInline />
            : <div className="document-preview" key={links[at]}><FileBadge name={file.name} /><strong>{file.name}</strong><small>{fileSize(file.size)}</small>{fileKind(file.name) === "pdf" && <a href={links[at]} target="_blank" rel="noreferrer">Open to check</a>}</div>}
      </div>
      {!round && (files.length > 1 || files.length < mostFiles) && <div className="media-review-strip" onPointerMove={drag} onPointerUp={letGo} onPointerLeave={() => { if (!pull.current?.on) letGo(); }} onContextMenu={(event) => event.preventDefault()}>
        {files.map((item, place) => <button type="button" key={links[place]} aria-label={`Show ${item.name}`} data-place={place} aria-current={place === at} className={pulled === item ? "is-pulled" : undefined} onPointerDown={(event) => lift(event, item)} onDragStart={(event) => event.preventDefault()} onClick={() => { if (skipClick.current) skipClick.current = false; else setIndex(place); }}>
          {!asDocument && item.type.startsWith("image/") ? <img src={links[place]} alt="" /> : !asDocument && isVisual(item) ? <video src={links[place]} muted preload="metadata" /> : <FileBadge name={item.name} />}
        </button>)}
        {files.length < mostFiles && <button type="button" className="add-more" aria-label="Add more" onClick={() => addRef.current?.click()}><Icon name="plus" /></button>}
      </div>}
      {canOnce && once && <p className="once-note" role="status">{files.length > 1 ? "Each photo can be opened one time." : "This photo can be opened one time."} It opens only in the INChat Android app, where screenshots are blocked.</p>}
      <form className="media-review-send" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        {!round && <textarea rows={1} maxLength={1000} value={caption} placeholder="Add a caption" aria-label="Caption" onChange={(event) => setCaption(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />}
        {canOnce && <button type="button" className="once-toggle" aria-pressed={once} aria-label="View once" title={once ? "Opens one time" : "Stays in the chat"} onClick={() => setOnce(!once)}><span className="once-mark" aria-hidden="true">1</span></button>}
        <span className="media-review-to">{to}</span>
        <button type="submit" className="send-button" aria-label="Send" disabled={busy}>{busy ? <i className="busy-ring" /> : <Icon name="send" size={22} />}</button>
      </form>
      <input ref={addRef} type="file" multiple hidden accept={asDocument ? undefined : "image/*,video/*"} onChange={(event) => {
        const more = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (more.length) { setFiles((all) => [...all, ...more].slice(0, mostFiles)); setIndex(files.length); }
      }} />
    </>}
  </div>, document.querySelector(".app-shell") ?? document.body);
}


