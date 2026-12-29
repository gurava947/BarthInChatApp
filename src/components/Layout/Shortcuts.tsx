import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { Sheet } from "../Chats/Dialogs";
import type { Page } from "../../types";

const pages: Page[] = ["Home", "Reels", "Chats", "Explore", "Profile"];
const names = ["Home", "Reels", "Messages", "Search", "Profile"];
const list = [
  ["Ctrl K", "Search your chats"],
  ["Ctrl F", "Search in the open chat"],
  ["Alt N", "New message"],
  ["Alt ↑ ↓", "Previous or next chat"],
  ...names.map((name, place) => [`Alt ${place + 1}`, name]),
  ["Enter", "Send"],
  ["Shift Enter", "New line"],
  ["Esc", "Close what is open"],
  ["?", "Show these keys"],
];
export const isTyping = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));

/** Keyboard shortcuts for computers. */
export function Shortcuts({ onPage, onNewMessage, onStep }: { onPage: (page: Page) => void; onNewMessage: () => void; onStep: (by: 1 | -1) => void }) {
  const [help, setHelp] = useState(false);
  const act = useRef({ onPage, onNewMessage, onStep });
  act.current = { onPage, onNewMessage, onStep };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const key = event.key.toLowerCase();
      const go = (action: () => void) => { event.preventDefault(); action(); };
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === "k") return go(() => {
        act.current.onPage("Chats");
        window.setTimeout(() => document.querySelector<HTMLInputElement>(".chat-sidebar .search-box input")?.focus(), 120);
      });
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (/^[1-5]$/.test(event.key)) return go(() => act.current.onPage(pages[Number(event.key) - 1]));
        if (key === "n") return go(act.current.onNewMessage);
        if (key === "arrowdown" || key === "arrowup") return go(() => act.current.onStep(key === "arrowdown" ? 1 : -1));
      }
      if (event.key === "?" && !event.ctrlKey && !isTyping(event.target)) go(() => setHelp(true));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return help ? <Sheet title={t("Keyboard shortcuts")} onClose={() => setHelp(false)}><dl className="key-list">{list.map(([keys, name]) => <div key={keys + name}><dt>{t(name)}</dt><dd>{keys.split(" ").map((item) => <kbd key={item}>{item}</kbd>)}</dd></div>)}</dl></Sheet> : null;
}
