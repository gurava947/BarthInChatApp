// Bars that float over a list. Each bar's height goes into a CSS variable of the element around them, so the
// list leaves room for the bars and whatever scrolls can pass underneath.
import { useLayoutEffect, useRef, type RefObject } from "react";

export function useBars(host: RefObject<HTMLElement | null>, bars: Record<string, string>, onResize?: () => void) {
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
    const measure = () => {
      for (const { variable, bar } of found) frame.style.setProperty(variable, `${bar.offsetHeight}px`);
      changed.current?.();
    };
    measure();
    const watcher = new ResizeObserver(measure);
    for (const { bar } of found) watcher.observe(bar);
    return () => watcher.disconnect();
  }, [host]);
}
