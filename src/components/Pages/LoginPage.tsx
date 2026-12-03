import { useState, type FormEvent } from "react";

type AuthMode = "sign-in" | "sign-up";

export function LoginPage({
  onLogin,
  onResetPassword,
  passwordRecovery,
  onUpdatePassword,
  mfaPending,
  onVerifyMfa,
  onCancelMfa,
  error,
}: {
  onLogin: (name: string, email: string, password: string, mode: AuthMode) => Promise<string | void>;
  onResetPassword: (email: string) => Promise<void>;
  passwordRecovery: boolean;
  onUpdatePassword: (password: string) => Promise<string | void>;
  mfaPending: boolean;
  onVerifyMfa: (code: string) => Promise<void>;
  onCancelMfa: () => void;
  error: string;
}) {
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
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
        await onVerifyMfa(mfaCode);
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
      <span className="brand-mark login-mark">IN</span>
      <div className="eyebrow">{passwordRecovery ? "PASSWORD RECOVERY" : mfaPending ? "TWO-STEP VERIFICATION" : "SECURE SIGN IN"}</div>
      <h1>{passwordRecovery ? "Set a new password" : mfaPending ? "Check your authenticator" : mode === "sign-in" ? "Welcome to INChat" : "Create your account"}</h1>
      <p>{passwordRecovery ? "Choose a new password with at least 12 characters." : mfaPending ? "Enter the current six-digit code from your authenticator app to finish signing in." : "Sign in to find people, send connection requests, and chat after they accept."}</p>
      {!passwordRecovery && !mfaPending && mode === "sign-up" && <label>Display name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={60} required /></label>}
      {!passwordRecovery && !mfaPending && <label>Email<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" required /></label>}
      {!mfaPending && <label>{passwordRecovery ? "New password" : "Password"}<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete={passwordRecovery || mode === "sign-up" ? "new-password" : "current-password"} minLength={passwordRecovery || mode === "sign-up" ? 12 : 1} required /></label>}
      {mfaPending && <label>Authenticator code<input value={mfaCode} onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required /></label>}
      {(formError || error) && <div className="login-error" role="alert">{formError || error}</div>}
      {formMessage && <div className="login-success" role="status">{formMessage}</div>}
      <button className="primary-button login-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : passwordRecovery ? "Update password" : mfaPending ? "Verify and sign in" : mode === "sign-in" ? "Sign in" : "Create account"}</button>
      {!passwordRecovery && !mfaPending && mode === "sign-in" && <button className="text-button" type="button" onClick={() => void resetPassword()} disabled={busy}>Forgot password?</button>}
      <small>{passwordRecovery ? "After the update, sign in with your new password." : mfaPending ? "Codes refresh frequently; wait for the next code if this one expires." : mode === "sign-up" ? "Use at least 12 characters. Verify your email before signing in." : "Your account is protected by Supabase authentication."}</small>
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
