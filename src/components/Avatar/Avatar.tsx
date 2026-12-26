import { photoCopy } from "../../utils/speed";
import { toneOf } from "../../utils/tone";
import { Icon } from "../Icon";

/** A person's photo, or their initials on their own colour. */
export function Avatar({ id, initials, online = false, className = "", imageUrl = "" }: { id: string; initials: string; online?: boolean; className?: string; imageUrl?: string }) {
  const tone = toneOf(id);
  return <span className={`avatar ${className}`.trim()} data-tone={imageUrl ? undefined : tone} aria-hidden="true">{imageUrl ? <img className="avatar-image" src={photoCopy(imageUrl, 60)} alt="" decoding="async" /> : tone === "saved" ? <Icon name="bookmark" size={24} /> : initials}{online && <i className="online-dot" />}</span>;
}
