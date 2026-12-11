import { Icon } from "../Icon";

/** A small moving picture of what a step is about. Decoration only. */
export function Demo({ kind }: { kind: "why" | "scan" | "code" | "codes" | "lock" }) {
  return <div className={`demo is-${kind}`} aria-hidden="true">
    {kind === "why" && <>
      <span className="demo-tile"><Icon name="key" size={26} /></span><u><i /><i /><i /></u>
      <span className="demo-tile"><Icon name="phone" size={28} /><b>482 913</b></span><u><i /><i /><i /></u>
      <span className="demo-tile is-end"><Icon name="lock" size={26} /><Icon name="check" size={28} /></span>
    </>}
    {kind === "scan" && <div className="demo-phone"><Icon name="qr" size={46} /><em /></div>}
    {kind === "code" && <div className="demo-phone"><svg viewBox="0 0 36 36" width="34" height="34"><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" pathLength="100" /></svg><b><span>482 913</span><span>057 326</span><span>731 640</span></b></div>}
    {kind === "codes" && <div className="demo-paper">{[0, 1, 2, 3].map((line) => <span key={line}><Icon name="check" size={15} /><i /></span>)}</div>}
    {kind === "lock" && <div className="demo-phone"><Icon name="lock" size={30} /><u><i /><i /><i /><i /></u></div>}
  </div>;
}
