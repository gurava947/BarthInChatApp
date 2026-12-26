// One picture of a video, for grids. The server makes it a minute or so after the upload; until then the video itself shows its
// first picture, as before.
import { useState } from "react";
import { nearest, stillOf, videoCopy } from "../../utils/speed";

export function VideoStill({ url, className, label }: { url: string; className?: string; label?: string }) {
  const still = stillOf(url);
  const [plain, setPlain] = useState(false);
  return plain || !still
    ? <video className={className} src={`${nearest(videoCopy(url, 240))}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-label={label} aria-hidden={label ? undefined : true} />
    : <img className={className} src={still} alt={label ?? ""} loading="lazy" decoding="async" draggable={false} onError={() => setPlain(true)} />;
}
