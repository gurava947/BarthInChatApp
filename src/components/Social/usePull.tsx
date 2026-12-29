// Pull down at the top of a page to reload it, with a spinner that follows the finger.
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { buzz } from "../../utils/prefs";

const threshold = 64;

export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => {
    const bar = ref.current;
    const page = bar?.closest<HTMLElement>(".chat-list, .main-content");
    if (!bar || !page) return;
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;
    let running = false;
    const show = (height: number, animate: boolean) => {
      bar.style.transition = animate ? "height .22s ease" : "none";
      bar.style.height = `${height}px`;
      bar.style.setProperty("--pull", String(Math.min(1, height / threshold)));
    };
    const onStart = (event: globalThis.TouchEvent) => {
      start = !running && page.scrollTop <= 0 && event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
      pulling = false;
      distance = 0;
    };
    const onMove = (event: globalThis.TouchEvent) => {
      if (!start) return;
      const dx = event.touches[0].clientX - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!pulling) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy <= 0 || Math.abs(dx) > dy || page.scrollTop > 0) { start = null; return; }
        pulling = true;
      }
      distance = Math.min(96, Math.max(0, dy) * 0.45);
      show(distance, false);
    };
    const onEnd = () => {
      if (!pulling) return;
      start = null;
      pulling = false;
      if (distance < threshold * 0.8) { show(0, true); return; }
      running = true;
      setBusy(true);
      show(threshold, true);
      buzz(8);
      void Promise.all([refresh.current().catch(() => undefined), new Promise((resolve) => window.setTimeout(resolve, 450))]).then(() => {
        running = false;
        setBusy(false);
        show(0, true);
      });
    };
    page.addEventListener("touchstart", onStart, { passive: true });
    page.addEventListener("touchmove", onMove, { passive: true });
    page.addEventListener("touchend", onEnd);
    page.addEventListener("touchcancel", onEnd);
    return () => {
      page.removeEventListener("touchstart", onStart);
      page.removeEventListener("touchmove", onMove);
      page.removeEventListener("touchend", onEnd);
      page.removeEventListener("touchcancel", onEnd);
    };
  }, []);
  return <div ref={ref} className={`so-pull${busy ? " is-busy" : ""}`} role={busy ? "status" : undefined} aria-label={busy ? t("Refreshing") : undefined}><i /></div>;
}
