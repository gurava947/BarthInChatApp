import { Avatar } from "../Avatar";
import "./Layout.css";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

export function Topbar({ onHome, onProfile, userName, avatarUrl = "", unreadCount, darkMode, onToggleTheme }: { onHome: () => void; onProfile: () => void; userName: string; avatarUrl?: string; unreadCount: number; darkMode: boolean; onToggleTheme: (x: number, y: number) => void }) {
  return <header className="topbar"><div className="topbar-inner"><button className="brand" type="button" onClick={onHome} aria-label="INChat home"><span className="brand-mark">IN</span><span className="brand-name">INChat<span className="brand-period">.</span></span></button><div className="topbar-right"><span className="topbar-note"><span className="status-pulse" />{unreadCount ? `${unreadCount} unread message${unreadCount === 1 ? "" : "s"}` : "All caught up"}</span><button className={`theme-toggle${darkMode ? " is-night" : " is-day"}`} type="button" aria-pressed={darkMode} aria-label={darkMode ? "Switch to day mode" : "Switch to night mode"} title={darkMode ? "Day mode" : "Night mode"} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onToggleTheme(box.left + box.width / 2, box.top + box.height / 2); }}>
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <mask id="theme-toggle-cut"><rect width="24" height="24" fill="#fff" /><circle className="theme-toggle-cut" cx="24" cy="3" r="7" fill="#000" /></mask>
    <circle className="theme-toggle-body" cx="12" cy="12" r="8" fill="currentColor" mask="url(#theme-toggle-cut)" />
    <g className="theme-toggle-rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4 6 18M18 6l1.4-1.4" /></g>
  </svg>
</button><button className="topbar-profile-button" type="button" aria-label="Open your profile" title="Your profile" onClick={onProfile}><Avatar initials={initials(userName)} imageUrl={avatarUrl} bg="#e2f3e8" fg="#159b62" /></button></div></div></header>;
}
