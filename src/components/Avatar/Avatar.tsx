import type { CSSProperties } from "react";

export function Avatar({ initials, bg, fg, online = false, className = "", imageUrl = "" }: { initials: string; bg: string; fg: string; online?: boolean; className?: string; imageUrl?: string }) {
  return <span className={`avatar ${className}`} style={{ "--avatar-bg": bg, "--avatar-fg": fg } as CSSProperties} aria-hidden="true">{imageUrl ? <img className="avatar-image" src={imageUrl} alt="" /> : initials}{online && <i className="online-dot" />}</span>;
}
