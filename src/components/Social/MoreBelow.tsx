// The end of what is drawn: when it comes near, more is drawn or loaded.
import { useEffect, useRef } from "react";

export function MoreBelow({ onNear, near = "150% 0px" }: { onNear: () => void; near?: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  const run = useRef(onNear);
  run.current = onNear;
  // Watched again each time it is drawn: when what came did not fill the page, it goes on.
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) run.current(); }, { rootMargin: near });
    if (mark.current) observer.observe(mark.current);
    return () => observer.disconnect();
  });
  return <span ref={mark} className="so-more-below" aria-hidden="true" />;
}
