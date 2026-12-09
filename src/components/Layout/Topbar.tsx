import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import "./Layout.css";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

export function Topbar({ onHome, onProfile, userName, avatarUrl = "", unreadCount, darkMode, onToggleTheme }: { onHome: () => void; onProfile: () => void; userName: string; avatarUrl?: string; unreadCount: number; darkMode: boolean; onToggleTheme: (x: number, y: number) => void }) {
  return <header className="topbar"><div className="topbar-inner"><button className="brand" type="button" onClick={onHome} aria-label="INChat home"><span className="brand-mark">IN</span><span className="brand-name">INChat<span className="brand-period">.</span></span></button><div className="topbar-right"><span className="topbar-note"><span className="status-pulse" />{unreadCount ? `${unreadCount} unread message${unreadCount === 1 ? "" : "s"}` : "All caught up"}</span><button className={`topbar-theme-toggle${darkMode ? " is-dark" : ""}`} type="button" role="switch" aria-checked={darkMode} aria-label="Dark mode" title={darkMode ? "Switch to day mode" : "Switch to night mode"} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onToggleTheme(box.left + box.width / 2, box.top + box.height / 2); }}><span className="topbar-theme-knob"><Icon name={darkMode ? "moon" : "sun"} size={15} /></span></button><button className="topbar-profile-button" type="button" aria-label="Open your profile" title="Your profile" onClick={onProfile}><Avatar initials={initials(userName)} imageUrl={avatarUrl} bg="#e2f3e8" fg="#159b62" /></button></div></div></header>;
}
