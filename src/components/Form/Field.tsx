import { t } from "../../i18n";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { passwordStrength } from "../../services/auth";
import { Icon } from "../Icon";

type FieldProps = { label: string; problem?: string; after?: ReactNode } & InputHTMLAttributes<HTMLInputElement>;

/** A box to type in whose name moves up out of the way. */
export function Field({ label, problem = "", after, ...input }: FieldProps) {
  const id = useId();
  return <div className={`field-box${problem ? " is-wrong" : ""}${after ? " has-after" : ""}`}>
    <div>
      <input id={id} placeholder=" " aria-invalid={Boolean(problem)} aria-describedby={problem ? `${id}-problem` : undefined} {...input} />
      <label htmlFor={id}>{label}</label>
      {after}
    </div>
    {problem && <small id={`${id}-problem`} role="alert">{problem}</small>}
  </div>;
}

/** A password, with an eye to show it; "isNew" adds how strong it is. */
export function PasswordField({ isNew = false, ...field }: FieldProps & { isNew?: boolean }) {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const text = String(field.value ?? "");
  const strength = passwordStrength(text);
  return <div className="field-password">
    <Field {...field} type={shown ? "text" : "password"} onKeyUp={(event) => setCaps(event.getModifierState("CapsLock"))} onBlur={(event) => { setCaps(false); field.onBlur?.(event); }}
      after={<button type="button" className="field-eye" aria-label={shown ? t("Hide password") : t("Show password")} aria-pressed={shown} onClick={() => setShown((on) => !on)}><Icon name={shown ? "eyeOff" : "eye"} size={20} /></button>} />
    {caps && <small className="field-note">{t("Caps Lock is on")}</small>}
    {isNew && text && <div className="strength" data-score={strength.score}><span aria-hidden="true"><i /><i /><i /><i /></span><small aria-live="polite">{strength.word}</small></div>}
  </div>;
}
