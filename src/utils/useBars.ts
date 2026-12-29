// Bars that float over a list. Each bar's height goes into a CSS variable of the element around them, so the
// list leaves room for the bars and whatever scrolls can pass underneath.
import { useLayoutEffect, useRef, type RefObject } from "react";

export function useBars(host: RefObject<HTMLElement | null>, bars: Record<string, string>, onResize?: (grown: Record<string, number>) => void) {
  const changed = useRef(onResize);
  changed.current = onResize;
  const names = useRef(bars);
  useLayoutEffect(() => {
    const frame = host.current;
    if (!frame) return;
    const found = Object.entries(names.current).flatMap(([variable, selector]) => {
      const bar = frame.querySelector<HTMLElement>(`:scope > ${selector}`);
      return bar ? [{ variable, bar }] : [];
    });
    const heights: Record<string, number> = {};
    let first = true;
    const measure = () => {
      const grown: Record<string, number> = {};
      for (const { variable, bar } of found) {
        const height = bar.offsetHeight;
        grown[variable] = height - (heights[variable] ?? height);
        // Every element inside reads the variable, so writing it again restyles all of them: only a new height is written.
        if (heights[variable] !== height) frame.style.setProperty(variable, `${height}px`);
        heights[variable] = height;
      }
      if (Object.values(grown).some(Boolean) || first) changed.current?.(grown);
      first = false;
    };
    measure();
    const watcher = new ResizeObserver(measure);
    for (const { bar } of found) watcher.observe(bar);
    return () => watcher.disconnect();
  }, [host]);
}
