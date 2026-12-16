import { t } from "../../i18n";
/** The sun and moon switch between day and night mode. */
export function ThemeToggle({ darkMode, onToggle }: { darkMode: boolean; onToggle: (x: number, y: number) => void }) {
  return <button className={`theme-toggle${darkMode ? " is-night" : " is-day"}`} type="button" aria-pressed={darkMode} aria-label={darkMode ? t("Switch to day mode") : t("Switch to night mode")} title={darkMode ? t("Day mode") : t("Night mode")} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); onToggle(box.left + box.width / 2, box.top + box.height / 2); }}>
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <mask id="theme-toggle-cut"><rect width="24" height="24" fill="#fff" /><circle className="theme-toggle-cut" cx="24" cy="3" r="7" fill="#000" /></mask>
    <circle className="theme-toggle-body" cx="12" cy="12" r="8" fill="currentColor" mask="url(#theme-toggle-cut)" />
    <g className="theme-toggle-rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4 6 18M18 6l1.4-1.4" /></g>
  </svg>
</button>;
}
