// New post: choose a photo, frame it, write a caption and share.
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent } from "react";
import { Glyph } from "./Glyph";
import { Face, errorText, useSocial } from "./context";
import { cropImageFile, getImageCropGeometry, type ImageCropAspect, type ImageCropSettings } from "../../utils/cropImage";

const start: ImageCropSettings = { aspect: "square", zoom: 1, x: 0, y: 0 };

export function PostComposer({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const { user, createPost, notify } = useSocial();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [crop, setCrop] = useState<ImageCropSettings>(start);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; crop: ImageCropSettings; panX: number; panY: number } | null>(null);
  const still = file?.type === "image/gif";
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!picked) return;
    if (!picked.type.startsWith("image/")) return notify("Choose an image for your post. Share videos as a reel.");
    if (picked.size > 25 * 1024 * 1024) return notify("Choose an image smaller than 25 MB.");
    setSize(null);
    setCrop(start);
    setFile(picked);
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
      await createPost("post", file ? await cropImageFile(file, crop) : null, caption.trim());
      notify("Post shared.");
      onDone();
    } catch (cause) {
      notify(errorText(cause, "Could not publish this post."));
      setBusy(false);
    }
  };
  return <form className="so-composer" aria-label="Create post" onSubmit={(event) => void submit(event)}>
    <header className="so-bar">
      <button type="button" className="so-icon" aria-label="Close post composer" disabled={busy} onClick={onClose}><Glyph name="close" /></button>
      <h1>New post</h1>
      <button type="submit" className="so-link" disabled={busy || (!caption.trim() && !file)}>{busy ? "Sharing…" : "Share"}</button>
    </header>
    <div className="so-composer-body">
      <input ref={input} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif" tabIndex={-1} aria-hidden="true" onChange={choose} />
      {preview
        ? <>
          <div className={`feed-image-crop-window aspect-${crop.aspect}${still ? " is-static" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <img src={preview} alt="Selected post crop preview" draggable={false} onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={still ? { position: "relative", width: "100%", height: "100%", objectFit: "contain" } : size ? getImageCropGeometry(size.width, size.height, crop).previewStyle : { display: "none" }} />
          </div>
          <div className="so-chips is-centered">
            {!still && (["square", "portrait", "landscape"] as ImageCropAspect[]).map((aspect) => <button key={aspect} type="button" aria-pressed={crop.aspect === aspect} onClick={() => setCrop((current) => ({ ...current, aspect }))}>{aspect[0].toUpperCase() + aspect.slice(1)}</button>)}
            <button type="button" onClick={() => input.current?.click()}>Change</button>
            <button type="button" onClick={() => setFile(null)}>Remove</button>
          </div>
          {!still && <label className="so-range">Zoom<input type="range" min="1" max="3" step="0.05" value={crop.zoom} onChange={(event) => setCrop((current) => ({ ...current, zoom: Number(event.target.value) }))} /></label>}
        </>
        : <button type="button" className="so-pick" onClick={() => input.current?.click()}><Glyph name="gallery" size={40} /><strong>Add a photo</strong><small>or share only a thought</small></button>}
      <div className="so-caption-box"><Face id={user.id} name={user.name} size={36} /><textarea value={caption} maxLength={1000} rows={4} aria-label="Caption" placeholder="Write a caption or share a thought…" onChange={(event) => setCaption(event.target.value)} /></div>
      <small className="so-hint">{caption.length}/1000</small>
    </div>
  </form>;
}
