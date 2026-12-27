// New post: choose up to ten photos, frame each, write a caption and share.
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent } from "react";
import { Glyph } from "./Glyph";
import { MentionHints } from "./Caption";
import { Face, errorText, useSocial } from "./context";
import { ConfirmSheet } from "../Chats/Dialogs";
import { useLayer } from "../../utils/layers";
import { cropImageFile, getImageCropGeometry, type ImageCropAspect, type ImageCropSettings } from "../../utils/cropImage";

const start: ImageCropSettings = { aspect: "square", zoom: 1, x: 0, y: 0 };

const most = 10;

/** One of the chosen photos in the row below the frame. */
function Chosen({ file, place, current, onPick }: { file: File; place: number; current: boolean; onPick: () => void }) {
  const [link, setLink] = useState("");
  useEffect(() => { const url = URL.createObjectURL(file); setLink(url); return () => URL.revokeObjectURL(url); }, [file]);
  return <button type="button" aria-label={`Photo ${place + 1}`} aria-pressed={current} onClick={onPick}>{link && <img src={link} alt="" decoding="async" />}</button>;
}

export function PostComposer({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const { user, createPost, notify } = useSocial();
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<{ file: File; crop: ImageCropSettings }[]>([]);
  const [at, setAt] = useState(0);
  const { file = null, crop = start } = photos[at] ?? {};
  const setCrop = (change: (current: ImageCropSettings) => ImageCropSettings) => setPhotos((all) => all.map((photo, place) => place === at ? { ...photo, crop: change(photo.crop) } : photo));
  const [preview, setPreview] = useState("");
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; crop: ImageCropSettings; panX: number; panY: number } | null>(null);
  // What was chosen or written is not thrown away by one tap on Back or on the cross.
  const begun = Boolean(photos.length || caption.trim());
  const [leaving, setLeaving] = useState(false);
  useLayer(() => { if (!busy) setLeaving(true); }, begun);
  const still = file?.type === "image/gif";
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!picked.length) return;
    if (picked.some((item) => !item.type.startsWith("image/"))) return notify("Choose photos for your post. Share videos as a reel.");
    if (picked.some((item) => item.size > 25 * 1024 * 1024)) return notify("Choose photos smaller than 25 MB.");
    if (photos.length + picked.length > most) notify(`A post can have up to ${most} photos.`);
    // All photos of one post share a shape, so that nothing jumps while they are swiped.
    const next = [...photos, ...picked.map((item) => ({ file: item, crop: { ...start, aspect: photos[0]?.crop.aspect ?? start.aspect } }))].slice(0, most);
    setSize(null);
    setPhotos(next);
    setAt(Math.min(photos.length, next.length - 1));
  };
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (still || !size) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const geometry = getImageCropGeometry(size.width, size.height, crop);
    drag.current = {
      x: event.clientX, y: event.clientY, crop,
      panX: (size.width - geometry.cropWidth) * event.currentTarget.clientWidth / geometry.cropWidth / 2,
      panY: (size.height - geometry.cropHeight) * event.currentTarget.clientHeight / geometry.cropHeight / 2,
    };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from) return;
    const clamp = (value: number) => Math.max(-1, Math.min(1, value));
    setCrop((current) => ({ ...current, x: clamp(from.crop.x - (event.clientX - from.x) / Math.max(1, from.panX)), y: clamp(from.crop.y - (event.clientY - from.y) / Math.max(1, from.panY)) }));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if ((!caption.trim() && !file) || busy) return;
    setBusy(true);
    try {
      const ready: File[] = [];
      for (const photo of photos) ready.push(await cropImageFile(photo.file, photo.crop));
      await createPost("post", ready, caption.trim());
      notify("Post shared.");
      onDone();
    } catch (cause) {
      notify(errorText(cause, "Could not publish this post."));
      setBusy(false);
    }
  };
  return <form className="so-composer" aria-label="Create post" onSubmit={(event) => void submit(event)}>
    {leaving && <ConfirmSheet title="Discard this post?" message="The photos and words in it will not be kept." action="Discard" onClose={() => setLeaving(false)} onConfirm={onClose} />}
    <header className="so-bar">
      <button type="button" className="so-icon" aria-label="Close post composer" disabled={busy} onClick={() => begun ? setLeaving(true) : onClose()}><Glyph name="close" /></button>
      <h1>New post</h1>
      <button type="submit" className="so-share" disabled={busy || (!caption.trim() && !file)}>{busy ? "Sharing…" : "Share"}</button>
    </header>
    <div className="so-composer-body">
      <input ref={input} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple tabIndex={-1} aria-hidden="true" onChange={choose} />
      {preview
        ? <>
          <div className={`feed-image-crop-window aspect-${crop.aspect}${still ? " is-static" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <img src={preview} alt="Selected post crop preview" draggable={false} onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={still ? { position: "relative", width: "100%", height: "100%", objectFit: "contain" } : size ? getImageCropGeometry(size.width, size.height, crop).previewStyle : { display: "none" }} />
          </div>
          <div className="so-chips is-centered">
            {!still && (["square", "portrait", "landscape"] as ImageCropAspect[]).map((aspect) => <button key={aspect} type="button" aria-pressed={crop.aspect === aspect} onClick={() => setPhotos((all) => all.map((photo) => ({ ...photo, crop: { ...photo.crop, aspect } })))}>{aspect[0].toUpperCase() + aspect.slice(1)}</button>)}
            {photos.length < most && <button type="button" onClick={() => input.current?.click()}>Add photos</button>}
            <button type="button" onClick={() => { setPhotos((all) => all.filter((_, place) => place !== at)); setAt(Math.max(0, at - 1)); setSize(null); }}>Remove</button>
          </div>
          {photos.length > 1 && <div className="so-chosen" role="group" aria-label="Chosen photos">{photos.map((photo, place) => <Chosen key={place} file={photo.file} place={place} current={place === at} onPick={() => { setSize(null); setAt(place); }} />)}</div>}
          {!still && <label className="so-range">Zoom<input type="range" min="1" max="3" step="0.05" value={crop.zoom} onChange={(event) => setCrop((current) => ({ ...current, zoom: Number(event.target.value) }))} /></label>}
        </>
        : <button type="button" className="so-pick" onClick={() => input.current?.click()}><Glyph name="gallery" size={40} /><strong>Add photos</strong><small>up to 10, or share only a thought</small></button>}
      <MentionHints text={caption} onPick={(value) => setCaption(value.slice(0, 1000))} />
      <div className="so-caption-box"><Face id={user.id} name={user.name} size={36} /><textarea value={caption} maxLength={1000} rows={4} aria-label="Caption" placeholder="Write a caption or share a thought…" onChange={(event) => setCaption(event.target.value)} /></div>
      <small className="so-hint">{caption.length}/1000</small>
    </div>
  </form>;
}
