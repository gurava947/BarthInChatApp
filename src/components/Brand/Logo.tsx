/** The INChat logo. It always moves by itself; "full" adds the name under the symbol. */
export function Logo({ height, full = false, className = "" }: { height: number; full?: boolean; className?: string }) {
  if (!full) return <img className={`inchat-logo ${className}`} src="/brand/mark.svg" height={height} width={Math.round(height * 545 / 435)} alt="INChat" draggable={false} />;
  return <span className={`inchat-logo is-full ${className}`} role="img" aria-label="INChat" style={{ height }}>
    <img className="logo-day" src="/brand/logo.svg" height={height} alt="" draggable={false} />
    <img className="logo-night" src="/brand/logo-night.svg" height={height} alt="" draggable={false} />
  </span>;
}
