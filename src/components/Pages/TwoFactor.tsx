import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import QRCode from "qrcode";
import { Icon } from "../Icon";
import { ConfirmSheet } from "../Chats/Dialogs";
import { api } from "../../services/api";
import type { TwoFactorStatus, User } from "../../types";

type Step = "" | "password" | "scan" | "codes" | "off" | "renew";
const reason = (cause: unknown) => cause instanceof Error ? cause.message : "That did not work. Try again.";
const when = (value: string) => new Date(value).toLocaleString([], { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

/** Two-factor sign-in: an authenticator app, backup codes, trusted devices and the way back after losing a phone. */
export function TwoFactorSettings({ user, older }: { user: User; older: ReactNode }) {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [step, setStep] = useState<Step>("");
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [forgetting, setForgetting] = useState(false);
  const load = () => api.twoFactor().then(setStatus);
  useEffect(() => { load().catch((cause: unknown) => setError(reason(cause))); }, []);

  const go = (next: Step) => { setStep(next); setCode(""); setPassword(""); setError(""); };
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await action(); } catch (cause) { setError(reason(cause)); } finally { setBusy(false); }
  };
  const copy = (text: string, what: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      window.setTimeout(() => setCopied(""), 1800);
    });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (step === "password") {
        const { checkPassword } = await import("../../services/supabase");
        await checkPassword(user.email, password);
        const made = await api.setUpTwoFactor(user.id);
        setSetup({ secret: made.secret, qr: await QRCode.toDataURL(made.uri, { margin: 1, width: 220 }) });
        go("scan");
      } else if (step === "scan") {
        const made = await api.enableTwoFactor(user.id, code.trim());
        setSetup(null);
        setCodes(made.codes);
        go("codes");
        await load();
      } else if (step === "renew") {
        const made = await api.newBackupCodes(user.id, code.trim());
        setCodes(made.codes);
        go("codes");
        await load();
      } else if (step === "off") {
        await api.disableTwoFactor(user.id, code.trim());
        go("");
        await load();
      }
    });
  };
  const save = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`INChat backup codes for ${user.email}\nEach code works once. Keep them somewhere safe.\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
    link.download = "INChat backup codes.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  if (status?.method === "supabase") return <>{older}</>;
  const on = status?.method === "app";
  const codeField = <label className="two-step-field">{step === "off" ? "Code from your app, or a backup code" : "Six-digit code from your app"}
    <input value={code} autoFocus inputMode={step === "off" ? "text" : "numeric"} autoComplete="one-time-code" maxLength={step === "off" ? 12 : 6} aria-invalid={Boolean(error)} onChange={(event) => setCode(step === "off" ? event.target.value : event.target.value.replace(/\D/g, ""))} required />
  </label>;
  const actions = (label: string) => <div className="two-step-actions">
    <button type="button" disabled={busy} onClick={() => go("")}>Cancel</button>
    <button type="submit" className="is-main" aria-busy={busy} disabled={busy}>{busy ? "Checking…" : label}</button>
  </div>;
  const problem = error && <small className="field-error" role="alert">{error}</small>;

  return <div className="two-step">
    <div className="setting-row">
      <span className="setting-icon"><Icon name="lock" size={19} /></span>
      <span className="setting-copy"><strong>Two-factor sign-in</strong><small>{on ? "A code from your phone is needed on every new device." : "Ask for a code from your phone as well as your password."}</small></span>
      <span className={`security-status-badge${on ? " is-enabled" : ""}`}>{on ? "ON" : "OFF"}</span>
    </div>

    {on && status.recoveryAt && <div className="two-step-alert" role="alert">
      <p><strong>Someone asked to turn two-factor off without a code.</strong> It turns off on {when(status.recoveryAt)}. If this was not you, cancel it and change your password.</p>
      <button type="button" disabled={busy} onClick={() => void run(async () => setStatus(await api.cancelRecovery(user.id)))}>Cancel this request</button>
    </div>}

    {step === "" && status && !on && <button type="button" className="two-step-start" onClick={() => go("password")}>Turn on two-factor</button>}

    {step === "password" && <form className="two-step-card" onSubmit={submit}>
      <strong>First, confirm it is you</strong>
      <label className="two-step-field">Your INChat password<input type="password" autoFocus autoComplete="current-password" value={password} aria-invalid={Boolean(error)} onChange={(event) => setPassword(event.target.value)} required /></label>
      {problem}
      {actions("Continue")}
    </form>}

    {step === "scan" && setup && <form className="two-step-card" onSubmit={submit}>
      <ol className="two-step-list">
        <li>Open an authenticator app on your phone. Any app that makes six-digit codes works.</li>
        <li>Scan this picture with it.
          <img className="two-step-qr" src={setup.qr} alt="QR code for your authenticator app" width={190} height={190} />
          <span className="two-step-key"><code>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code><button type="button" onClick={() => copy(setup.secret, "key")}>{copied === "key" ? "Copied ✓" : "Copy key"}</button></span>
        </li>
        <li>Type the code the app shows.</li>
      </ol>
      {codeField}
      {problem}
      {actions("Turn on")}
    </form>}

    {step === "codes" && <div className="two-step-card">
      <strong>Save your backup codes</strong>
      <p>If you lose your phone, one of these lets you in. Each works once. They are shown only now.</p>
      <div className="two-step-codes">{codes.map((item) => <code key={item}>{item}</code>)}</div>
      <div className="two-step-actions">
        <button type="button" onClick={() => copy(codes.join("\n"), "codes")}>{copied === "codes" ? "Copied ✓" : "Copy"}</button>
        <button type="button" onClick={save}>Download</button>
        <button type="button" className="is-main" onClick={() => { setCodes([]); go(""); }}>I saved them</button>
      </div>
    </div>}

    {(step === "off" || step === "renew") && <form className="two-step-card" onSubmit={submit}>
      <strong>{step === "off" ? "Turn off two-factor" : "Make new backup codes"}</strong>
      {step === "renew" && <p>Your old backup codes stop working.</p>}
      {codeField}
      {problem}
      {actions(step === "off" ? "Turn off" : "Make new codes")}
    </form>}

    {on && step === "" && <>
      <button type="button" className="setting-row setting-row-action" onClick={() => go("renew")}>
        <span className="setting-icon"><Icon name="copy" size={19} /></span>
        <span className="setting-copy"><strong>Backup codes</strong><small>{status.codesLeft === 0 ? "None left. Make new ones now." : `${status.codesLeft} left`}</small></span><Icon name="chevron" size={18} className="setting-chevron" />
      </button>
      {status.trusted.map((device) => <div className="setting-row" key={device.id}>
        <span className="setting-icon"><Icon name="devices" size={19} /></span>
        <span className="setting-copy"><strong>{device.agent}{device.current ? " · This device" : ""}</strong><small>Trusted until {when(device.expiresAt)}</small></span>
        <button type="button" className="two-step-quiet" disabled={busy} onClick={() => void run(async () => setStatus(await api.forgetTrustedDevice(user.id, device.id)))}>Remove</button>
      </div>)}
      {status.trusted.length > 1 && <button type="button" className="two-step-quiet" onClick={() => setForgetting(true)}>Remove all trusted devices</button>}
      <button type="button" className="two-step-quiet is-danger" onClick={() => go("off")}>Turn off two-factor</button>
      {problem}
    </>}
    {!status && problem}
    {forgetting && <ConfirmSheet title="Remove trusted devices" message="Every device will ask for a code at the next sign-in." action="Remove all" onClose={() => setForgetting(false)} onConfirm={() => void run(async () => setStatus(await api.forgetTrustedDevice(user.id, "all")))} />}
  </div>;
}
