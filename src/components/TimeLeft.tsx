import { useEffect, useReducer } from "react";
import { timeLeft } from "../utils/livePlace";

/** "2 h 5 min left", kept right while it is on the screen. */
export function TimeLeft({ until, ended = "Sharing has ended" }: { until: string; ended?: string }) {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  const over = Date.parse(until) <= Date.now();
  useEffect(() => {
    if (over) return;
    const timer = window.setInterval(tick, 20_000);
    return () => window.clearInterval(timer);
  }, [over, until]);
  return <>{over ? ended : timeLeft(until)}</>;
}
