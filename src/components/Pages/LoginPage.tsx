import { useState, type FormEvent } from "react";
import { Logo } from "../Brand/Logo";

type AuthMode = "sign-in" | "sign-up";

export function LoginPage({
  onLogin,
  onResetPassword,
  passwordRecovery,
  onUpdatePassword,
  mfaPending,
  mfaByApp,
  onVerifyMfa,
  onLostPhone,
  onCancelMfa,
  error,
}: {
  onLogin: (name: string, email: string, password: string, mode: AuthMode) => Promise<string | void>;
  onResetPassword: (email: string) => Promise<void>;
  passwordRecovery: boolean;
  onUpdatePassword: (password: string) => Promise<string | void>;
  mfaPending: boolean;
  /** The code comes from INChat's own two-factor, which also takes backup codes. */
  mfaByApp: boolean;
  onVerifyMfa: (code: string, trust: boolean) => Promise<void>;
  onLostPhone: () => Promise<{ done: boolean; readyAt?: string }>;
  onCancelMfa: () => void;
  error: string;
}) {
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [trust, setTrust] = useState(true);
  const [useBackup, setUseBackup] = useState(false);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formMessage, setFormMessage] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    setFormMessage("");
    setBusy(true);
    try {
      if (mfaPending) {
        await onVerifyMfa(mfaCode, trust);
        setMfaCode("");
        return;
      }
      if (passwordRecovery) {
        const message = await onUpdatePassword(password);
        if (message) setFormMessage(message);
        setPassword("");
        return;
      }
      const message = await onLogin(name.trim(), email.trim(), password, mode);
      if (message) setFormMessage(message);
    } catch (loginError) {
      setFormError(loginError instanceof Error ? loginError.message : "Could not authenticate.");
    } finally {
      setBusy(false);
    }
  };

  const askRecovery = async () => {
    setBusy(true);
    setFormError("");
    try {
      const answer = await onLostPhone();
      setLost(false);
      setFormMessage(answer.done ? "Two-factor is now off. Sign in again with your password." : `Request saved. For your safety it takes three days: come back after ${answer.readyAt ? new Date(answer.readyAt).toLocaleString([], { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "three days"}, sign in, and choose this again. Any of your signed-in devices can cancel it.`);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not start the recovery.");
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    setFormError("");
    setFormMessage("");
    if (!email.trim()) {
      setFormError("Enter your email address first.");
      return;
    }
    setBusy(true);
    try {
      await onResetPassword(email.trim());
      setFormMessage("If an account exists for this email, a password reset link will be sent.");
    } catch (resetError) {
      setFormError(resetError instanceof Error ? resetError.message : "Could not request a password reset.");
    } finally {
      setBusy(false);
    }
  };

  return <main className="login-screen">
    <form className="login-card" onSubmit={submit}>
      <Logo height={148} full className="login-logo" />
            <h1>{passwordRecovery ? "Set a new password" : mfaPending ? "Enter your code" : mode === "sign-in" ? "Welcome to INChat" : "Create your account"}</h1>
      <p>{passwordRecovery ? "Choose a new password with at least 12 characters." : mfaPending ? useBackup ? "Enter one of the backup codes you saved. Each works once." : "Enter the six-digit code from your authenticator app." : "Sign in to find people, send connection requests, and chat after they accept."}</p>
      {!passwordRecovery && !mfaPending && mode === "sign-up" && <label>Display name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={60} required /></label>}
      {!passwordRecovery && !mfaPending && <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" required /></label>}
      {!mfaPending && <label>{passwordRecovery ? "New password" : "Password"}<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete={passwordRecovery || mode === "sign-up" ? "new-password" : "current-password"} minLength={passwordRecovery || mode === "sign-up" ? 12 : 1} required /></label>}
      {mfaPending && <label>{useBackup ? "Backup code" : "Six-digit code"}<input key={String(useBackup)} autoFocus value={mfaCode} onChange={(event) => setMfaCode(useBackup ? event.target.value.slice(0, 12) : event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode={useBackup ? "text" : "numeric"} autoComplete="one-time-code" aria-label={useBackup ? "Backup code" : "Authenticator code"} aria-invalid={Boolean(formError)} required /></label>}
      {mfaPending && mfaByApp && <label className="login-trust"><input type="checkbox" checked={trust} onChange={(event) => setTrust(event.target.checked)} /><span>Trust this device for 30 days</span></label>}
      {(formError || error) && <div className="login-error" role="alert">{formError || error}</div>}
      {formMessage && <div className="login-success" role="status">{formMessage}</div>}
      <button className="primary-button login-submit" type="submit" aria-busy={busy} disabled={busy}>{busy ? "Just a moment" : passwordRecovery ? "Update password" : mfaPending ? "Verify and sign in" : mode === "sign-in" ? "Sign in" : "Create account"}</button>
      {!passwordRecovery && !mfaPending && mode === "sign-in" && <button className="text-button" type="button" onClick={() => void resetPassword()} disabled={busy}>Forgot password?</button>}
      <small>{passwordRecovery ? "After the update, sign in with your new password." : mfaPending ? "Codes change every 30 seconds." : mode === "sign-up" ? "Use at least 12 characters. Verify your email before signing in." : "Your password is never shown to anyone."}</small>
      {mfaPending && mfaByApp && !lost && <div className="login-links">
        <button className="text-button" type="button" disabled={busy} onClick={() => { setUseBackup((on) => !on); setMfaCode(""); setFormError(""); }}>{useBackup ? "Use the app code" : "Use a backup code"}</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => setLost(true)}>I lost my phone</button>
      </div>}
      {mfaPending && lost && <div className="login-lost"><p>If you have no backup codes, INChat can turn two-factor off after three days. Your signed-in devices are told and can cancel it.</p><button className="text-button" type="button" disabled={busy} onClick={() => void askRecovery()}>Start the three-day wait</button><button className="text-button" type="button" onClick={() => setLost(false)}>Not now</button></div>}
      {mfaPending || passwordRecovery
        ? <button className="text-button" type="button" disabled={busy} onClick={onCancelMfa}>{passwordRecovery ? "Cancel recovery" : "Cancel sign in"}</button>
        : <button className="text-button" type="button" disabled={busy} onClick={() => {
          setMode((current) => current === "sign-in" ? "sign-up" : "sign-in");
          setFormError("");
          setFormMessage("");
        }}>
          {mode === "sign-in" ? "Create a new account" : "I already have an account"}
        </button>}
    </form>
  </main>;
}
