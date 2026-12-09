import { Avatar } from "../Avatar";
import "./Layout.css";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

export function Topbar({ onHome, onProfile, userName, avatarUrl = "", unreadCount, darkMode, onToggleTheme }: { onHome: () => void; onProfile: () => void; userName: string; avatarUrl?: string; unreadCount: number; darkMode: boolean; onToggleTheme: (x: number, y: number) => void }) {
  return <header className="topbar"><div className="topbar-inner"><button className="brand" type="button" onClick={onHome} aria-label="INChat home"><span className="brand-mark">IN</span><span className="brand-name">INChat<span className="brand-period">.</span></span></button><div className="topbar-right"><span className="topbar-note"><span className="status-pulse" />{unreadCount ? `${unreadCount} unread message${unreadCount === 1 ? "" : "s"}` : "All caught up"}</span><button className={`theme-bulb${darkMode ? " is-off" : " is-on"}`} type="button" aria-pressed={!darkMode} aria-label={darkMode ? "Turn the light on (day mode)" : "Turn the light off (night mode)"} title={darkMode ? "Day mode" : "Night mode"} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onToggleTheme(box.left + box.width / 2, box.top + box.height / 2); }}>
  <svg viewBox="0 0 48 48" width="26" height="26" aria-hidden="true">
    <g className="theme-bulb-rays" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M24 3v4M9.2 9.2l2.8 2.8M38.8 9.2 36 12M4 22h4M40 22h4" /></g>
    <path className="theme-bulb-glass" d="M24 11c-6.6 0-11.5 5-11.5 11.2 0 4.2 2.2 7 4.4 9.1 1.4 1.4 2.1 2.8 2.1 4.4V37h10v-1.3c0-1.6.7-3 2.1-4.4 2.2-2.1 4.4-4.9 4.4-9.1C35.5 16 30.6 11 24 11Z" />
    <path className="theme-bulb-filament" d="M20.5 30.5c0-3 1.4-4.5 3.5-4.5s3.5 1.5 3.5 4.5" fill="none" strokeWidth="2.2" strokeLinecap="round" />
    <rect className="theme-bulb-base" x="19" y="38.5" width="10" height="3.6" rx="1.6" />
    <rect className="theme-bulb-base" x="20.5" y="43" width="7" height="2.6" rx="1.3" />
  </svg>
</button><button className="topbar-profile-button" type="button" aria-label="Open your profile" title="Your profile" onClick={onProfile}><Avatar initials={initials(userName)} imageUrl={avatarUrl} bg="#e2f3e8" fg="#159b62" /></button></div></div></header>;
}
