import { navigation } from "../../data/appData";
import type { Page } from "../../types";
import { Icon } from "../Icon";

export function BottomNav({ page, onNavigate, supabaseChatMode = false, unreadCount = 0 }: { page: Page; onNavigate: (page: Page) => void; supabaseChatMode?: boolean; unreadCount?: number }) {
  const visibleNavigation = supabaseChatMode ? navigation.filter((item) => item.id === "Chats" || item.id === "Settings") : navigation;
  return <nav className="bottom-nav" aria-label="Main navigation">{visibleNavigation.map((item) => <button key={item.id} className={`nav-item${page === item.id ? " active" : ""}`} onClick={() => onNavigate(item.id)} aria-label={item.id} title={item.id} aria-current={page === item.id ? "page" : undefined}><span className="nav-icon-wrap"><Icon name={item.icon} size={21} />{item.id === "Chats" && unreadCount > 0 && <b className="nav-badge">{unreadCount > 99 ? "99+" : unreadCount}</b>}</span><span>{item.id}</span></button>)}</nav>;
}
