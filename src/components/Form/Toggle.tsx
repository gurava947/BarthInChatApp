// A switch, and a row with an icon, words and a switch.
import { Icon } from "../Icon";
import type { IconName } from "../../types";

export function Toggle({ checked, onClick, label }: { checked: boolean; onClick: () => void; label: string }) {
  return <button className={`toggle${checked ? " checked" : ""}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={(event) => { event.stopPropagation(); onClick(); }}><span /></button>;
}

export function ToggleRow({ icon, title, description, checked, onClick }: { icon: IconName; title: string; description: string; checked: boolean; onClick: () => void }) {
  return <div className="setting-row" onClick={onClick}>
    <span className="setting-icon"><Icon name={icon} size={19} /></span>
    <span className="setting-copy"><strong>{title}</strong><small>{description}</small></span>
    <Toggle checked={checked} onClick={onClick} label={title} />
  </div>;
}
