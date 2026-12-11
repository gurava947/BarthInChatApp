import { useFace } from "../../utils/faces";
import { toneOf } from "../../utils/tone";
import { Icon } from "../Icon";

/** A small round profile picture for lists: the photo, or the initials. */
export function MiniFace({ id, initials, className = "" }: { id: string; initials: string; className?: string }) {
  const photo = useFace(id);
  const tone = toneOf(id);
  return <span className={`mini-face ${className}`.trim()} data-tone={photo ? undefined : tone} aria-hidden="true">{photo ? <img src={photo} alt="" loading="lazy" /> : tone === "saved" ? <Icon name="bookmark" size={18} /> : initials}</span>;
}
