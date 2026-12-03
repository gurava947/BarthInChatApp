import { navigation } from "../../data/appData";
import type { Page } from "../../types";
import { Icon } from "../Icon";

export function BottomNav({ page, onNavigate, supabaseChatMode = false }: { page: Page; onNavigate: (page: Page) => void; supabaseChatMode?: boolean }) {
  const visibleNavigation = supabaseChatMode ? navigation.filter((item) => item.id === "Chats" || item.id === "Settings") : navigation;
  return <nav className="bottom-nav" aria-label="Main navigation">{visibleNavigation.map((item) => <button key={item.id} className={`nav-item${page === item.id ? " active" : ""}`} onClick={() => onNavigate(item.id)} aria-label={item.id} title={item.id} aria-current={page === item.id ? "page" : undefined}><span className="nav-icon-wrap"><Icon name={item.icon} size={21} /></span><span>{item.id}</span></button>)}</nav>;
}
