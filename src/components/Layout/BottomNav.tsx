import { t } from "../../i18n";
import type { Page } from "../../types";
import { Face, useSocial } from "../Social/context";
import { Glyph, type GlyphName } from "../Social/Glyph";

const items: { id: Page; label: string; glyph: GlyphName }[] = [
  { id: "Home", label: "Home", glyph: "home" },
  { id: "Reels", label: "Reels", glyph: "reels" },
  { id: "Chats", label: "Chats", glyph: "chats" },
  { id: "Explore", label: "Search", glyph: "search" },
  { id: "Profile", label: "Profile", glyph: "person" },
];
const chatOnly: typeof items = [items[2], { id: "Settings", label: "Settings", glyph: "gear" }];

export function BottomNav({ page, onNavigate, supabaseChatMode = false, unreadCount = 0 }: { page: Page; onNavigate: (page: Page) => void; supabaseChatMode?: boolean; unreadCount?: number }) {
  const { user } = useSocial();
  return <nav className="bottom-nav so-nav" aria-label={t("Main navigation")}>{(supabaseChatMode ? chatOnly : items).map((item) => {
    const active = page === item.id;
    return <button key={item.id} type="button" className={`nav-item${active ? " active" : ""}`} onClick={() => onNavigate(item.id)} aria-label={t(item.label)} title={t(item.label)} aria-current={active ? "page" : undefined}>
      <span className="nav-icon-wrap">{item.id === "Profile" ? <Face id={user.id} name={user.name} size={28} /> : <Glyph name={item.glyph} size={27} filled={active} />}
        {item.id === "Chats" && unreadCount > 0 && <b className="nav-badge">{unreadCount > 99 ? "99+" : unreadCount}</b>}</span>
      <span className="nav-label" aria-hidden="true">{t(item.label)}</span>
    </button>;
  })}</nav>;
}
