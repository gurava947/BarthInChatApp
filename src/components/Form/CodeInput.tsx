/** Six boxes for a six-digit code. One real field lies over all of them, so typing, pasting, the phone's
    code suggestion and screen readers work as in any field. */
export function CodeInput({ value, onChange, onDone, label, wrong = false, busy = false, autoFocus = false, length = 6 }: {
  value: string; onChange: (code: string) => void; onDone?: (code: string) => void; label: string; wrong?: boolean; busy?: boolean; autoFocus?: boolean; length?: number;
}) {
  return <div className={`code-input${wrong ? " is-wrong" : ""}${busy ? " is-busy" : ""}`}>
    <input value={value} inputMode="numeric" autoComplete="one-time-code" aria-label={label} aria-invalid={wrong} autoFocus={autoFocus} readOnly={busy} onChange={(event) => {
      const digits = event.target.value.replace(/\D/g, "").slice(0, length);
      onChange(digits);
      if (digits.length === length && digits !== value) onDone?.(digits);
    }} />
    <span aria-hidden="true">{Array.from({ length }, (_, at) => <i key={at} className={at < value.length ? "is-full" : at === value.length ? "is-next" : ""}>{value[at] ?? ""}</i>)}</span>
  </div>;
}
