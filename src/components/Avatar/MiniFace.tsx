import { useFace } from "../../utils/faces";

/** A small round profile picture for lists: the photo, or the initials. */
export function MiniFace({ id, initials, bg, fg, className = "" }: { id: string; initials: string; bg: string; fg: string; className?: string }) {
  const photo = useFace(id);
  return <span className={`mini-face ${className}`} style={{ background: bg, color: fg }} aria-hidden="true">{photo ? <img src={photo} alt="" loading="lazy" /> : initials}</span>;
}
