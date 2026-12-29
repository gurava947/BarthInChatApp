// A ring with one arc for each kind of thing, the total in the middle, and a row for each kind below. It draws itself when it appears; a tap shows one kind.
import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { formatBytes } from "./DataSettings";

export type Slice = { key: string; label: string; color: string; bytes: number };

export function Donut({ slices, caption = t("in all"), empty = t("Nothing yet") }: { slices: Slice[]; caption?: string; empty?: string }) {
  const [drawn, setDrawn] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setDrawn(true)));
    return () => cancelAnimationFrame(frame);
  }, []);
  const total = slices.reduce((sum, slice) => sum + slice.bytes, 0);
  const shown = slices.find((slice) => slice.key === picked);
  let start = 0;
  return <div className="usage-block">
    <div className="usage-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="usage-track" cx="60" cy="60" r="50" />
        {total > 0 && slices.map((slice) => {
          const share = slice.bytes / total * 100;
          const from = start;
          start += share;
          if (!share) return null;
          const length = Math.max(0.6, share - (share > 99 ? 0 : 1.2));
          return <circle key={slice.key} cx="60" cy="60" r="50" pathLength="100" stroke={slice.color} className={picked && picked !== slice.key ? "is-faint" : ""} strokeDasharray={share > 99.9 && drawn ? "101 0" : `${drawn ? length : 0} 100`} strokeDashoffset={-from} />;
        })}
      </svg>
      <span><strong className="usage-total">{formatBytes(shown ? shown.bytes : total)}</strong><small>{total === 0 ? empty : shown ? t(shown.label) : caption}</small></span>
    </div>
    <div className="usage-list">{slices.filter((slice) => slice.bytes > 0).map((slice) => <button type="button" className="usage-row" key={slice.key} aria-pressed={picked === slice.key} onClick={() => setPicked(picked === slice.key ? null : slice.key)}>
      <i style={{ background: slice.color }} /><span>{t(slice.label)}</span><small>{total ? Math.round(slice.bytes / total * 100) : 0}%</small><em>{formatBytes(slice.bytes)}</em>
    </button>)}</div>
  </div>;
}
