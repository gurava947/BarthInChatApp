import { useEffect, useState } from "react";

/** Draws its user again every `every` ms, and when the page is looked at again, so that "Active 5 minutes ago" stays true. */
export function useNow(every = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [every]);
  return now;
}
