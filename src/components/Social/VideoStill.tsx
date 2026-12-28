// One picture of a video, for grids. The server has it a little after the upload; until then, and for older videos, the first
// picture is read from the video itself while the tile is on the screen (utils/firstPicture.ts).
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { firstPicture } from "../../utils/firstPicture";
import { nearest, stillOf, videoCopy } from "../../utils/speed";

export function VideoStill({ url, className, label, still: given, style }: { url: string; className?: string; label?: string; /** An opened picture of an encrypted video. */ still?: string; style?: CSSProperties }) {
  const still = given ?? stillOf(url);
  const [plain, setPlain] = useState(false);
  return plain || !still
    ? <FirstPicture url={nearest(videoCopy(url, 240))} className={className} label={label} style={style} />
    : <img className={className} style={style} src={still} alt={label ?? ""} loading="lazy" decoding="async" draggable={false} onError={() => setPlain(true)} />;
}

function FirstPicture({ url, className, label, style }: { url: string; className?: string; label?: string; style?: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let giveUp: (() => void) | null = null;
    let shown = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (shown) return;
      if (!entry.isIntersecting) { giveUp?.(); giveUp = null; return; }
      giveUp ??= firstPicture(url, (picture) => {
        if (!picture) return;
        shown = true;
        observer.disconnect();
        target.width = picture.width;
        target.height = picture.height;
        target.getContext("2d")?.drawImage(picture, 0, 0);
        target.classList.add("is-shown");
      });
    });
    observer.observe(target);
    return () => { observer.disconnect(); if (!shown) giveUp?.(); };
  }, [url]);
  return <canvas ref={canvas} style={style} className={`first-picture${className ? ` ${className}` : ""}`} width={9} height={16} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
