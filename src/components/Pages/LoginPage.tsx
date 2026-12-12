import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Logo } from "../Brand/Logo";
import { ThemeToggle } from "../Layout/ThemeToggle";
import { CodeInput } from "../Form/CodeInput";
import { Field, PasswordField } from "../Form/Field";
import { Icon } from "../Icon";
import { languages, setLanguage, t } from "../../i18n";
import { usePrefs } from "../../utils/prefs";
import { isUnconfirmed, providers, signInProblem, type Provider } from "../../services/auth";

const LinkSignIn = lazy(() => import("./LinkSignIn").then((module) => ({ default: module.LinkSignIn })));

type View = "sign-in" | "sign-up" | "forgot" | "phone";
/** An email the app has just sent: a link to confirm a new account, or one to choose a new password. */
type Sent = { to: string; kind: "confirm" | "reset" };

const emailShape = /^\S+@\S+\.\S{2,}$/;
const marks: Record<Provider, ReactNode> = {
  google: <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>,
  azure: <svg viewBox="0 0 21 21" width="19" height="19" aria-hidden="true"><path fill="#F25022" d="M0 0h10v10H0z" /><path fill="#7FBA00" d="M11 0h10v10H11z" /><path fill="#00A4EF" d="M0 11h10v10H0z" /><path fill="#FFB900" d="M11 11h10v10H11z" /></svg>,
};

export function LoginPage({ onLogin, onProvider, onPhone, onResetPassword, onResend, passwordRecovery, onUpdatePassword, mfaPending, mfaByApp, onVerifyMfa, onLostPhone, onCancelMfa, error, darkMode, onToggleTheme }: {
  onLogin: (name: string, email: string, password: string, mode: "sign-in" | "sign-up") => Promise<"confirm" | void>;
  /** Signs in with a key that a phone has let this computer have. */
  onPhone: (key: string) => Promise<void>;
  onProvider: (provider: Provider) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  /** Sends the "confirm your email" link again. */
  onResend: (email: string) => Promise<void>;
  passwordRecovery: boolean;
  onUpdatePassword: (password: string) => Promise<string>;
  mfaPending: boolean;
  /** The code comes from INChat's own two-step sign-in, which also takes backup codes. */
  mfaByApp: boolean;
  onVerifyMfa: (code: string, trust: boolean) => Promise<void>;
  onLostPhone: () => Promise<{ done: boolean; readyAt?: string }>;
  onCancelMfa: () => void;
  error: string;
  darkMode: boolean;
  onToggleTheme: (x: number, y: number) => void;
}) {
  const { language } = usePrefs();
  const [view, setView] = useState<View>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState<Sent | null>(null);
  const [wait, setWait] = useState(0);
  const [checked, setChecked] = useState(false);
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(true);
  const [useBackup, setUseBackup] = useState(false);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState<"" | "form" | Provider>("");
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  // A phone would be scanning its own screen.
  const [roomy] = useState(() => window.matchMedia("(min-width: 700px) and (pointer: fine)").matches);
  const shown = passwordRecovery ? "recovery" : mfaPending ? "code" : sent ? "sent" : view;

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);
  // Coming back with the browser's Back button from Google or Microsoft.
  useEffect(() => {
    const back = () => setBusy("");
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);

  const go = (next: View) => { setView(next); setSent(null); setProblem(""); setNote(""); setChecked(false); };
  const run = async (what: "form" | Provider, action: () => Promise<unknown>) => {
    setBusy(what);
    setProblem("");
    setNote("");
    try {
      await action();
    } catch (cause) {
      setProblem(signInProblem(cause));
      return false;
    } finally {
      setBusy((current) => what === "form" ? "" : current);
    }
    return true;
  };
  const mailed = (kind: Sent["kind"], to: string, seconds = 60) => { setSent({ kind, to }); setWait(seconds); };
  const sendAgain = () => run("form", async () => {
    if (!sent) return;
    if (sent.kind === "confirm") await onResend(sent.to); else await onResetPassword(sent.to);
    setWait(60);
    setNote("Sent again.");
  });
  const withProvider = async (id: Provider) => { if (!await run(id, () => onProvider(id))) setBusy(""); };
  const emailProblem = checked && !emailShape.test(email.trim()) ? email.trim() ? "That email address does not look right." : "Enter your email address." : "";
  const verify = async (text = code) => {
    if (!await run("form", () => onVerifyMfa(text, trust))) setCode("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (shown === "code") { void verify(); return; }
    if (shown === "recovery") {
      void run("form", async () => { setNote(await onUpdatePassword(password)); setPassword(""); setView("sign-in"); });
      return;
    }
    setChecked(true);
    const address = email.trim();
    if (!emailShape.test(address)) return;
    if (shown === "forgot") { void run("form", async () => { await onResetPassword(address); mailed("reset", address); }); return; }
    if (!password || shown === "sign-up" && (!name.trim() || password.length < 12)) return;
    void run("form", async () => {
      try {
        if (await onLogin(name.trim(), address, password, shown === "sign-up" ? "sign-up" : "sign-in") !== "confirm") return;
      } catch (cause) {
        if (!isUnconfirmed(cause)) throw cause;
        mailed("confirm", address, 0);
        setNote("Confirm your email address to sign in.");
        return;
      }
      mailed("confirm", address);
      setPassword("");
    });
  };
  const askRecovery = () => run("form", async () => {
    const answer = await onLostPhone();
    setLost(false);
    setNote(answer.done ? "Two-step sign-in is now off. Sign in again." : `Request saved. To keep you safe it takes three days. Come back after ${answer.readyAt ? new Date(answer.readyAt).toLocaleString([], { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) : "three days"} and choose this again.`);
  });

  const heading = { "sign-in": "Welcome to INChat", "sign-up": "Create your account", forgot: "Forgot your password?", phone: "Sign in with your phone", sent: "Check your email", recovery: "Choose a new password", code: useBackup ? "Enter a backup code" : "Enter your code" }[shown];
  const lead = { "sign-in": "", "sign-up": "", forgot: "We will email you a link to choose a new one.", phone: "", sent: "", recovery: "Use at least 12 letters or numbers.", code: useBackup ? "Each of the codes you saved works once." : "Open your authenticator app and type the six digits." }[shown];
  const action = { "sign-in": "Sign in", "sign-up": "Create account", forgot: "Send the link", phone: "", sent: "", recovery: "Save new password", code: "Verify" }[shown];
  const message = problem || (shown === "sign-in" ? error : "");
  const told = <>
    {message && <div className="login-error" role="alert">{message}</div>}
    {note && <div className="login-note" role="status">{note}</div>}
  </>;

  return <main className="login-screen">
    <div className="login-lamp"><ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} /></div>
    <div className="login-language" role="group" aria-label="Language">{languages.map((item) => <button type="button" key={item.id} aria-pressed={language === item.id} onClick={() => setLanguage(item.id)}>{item.name}</button>)}</div>
    <form className="login-card" onSubmit={submit} noValidate aria-busy={Boolean(busy)}>
      {shown === "sent" || shown === "code"
        ? <span className={`login-art is-${shown}`} aria-hidden="true"><i /><Icon name={shown === "sent" ? "mail" : "shield"} size={38} /></span>
        : <Logo height={shown === "sign-in" ? 112 : 84} full className="login-logo" />}
      <div className="login-view" key={shown}>
        <h1>{t(heading)}</h1>
        {lead && <p>{t(lead)}</p>}

        {(shown === "sign-in" || shown === "sign-up") && <>
          <div className="login-providers">{providers.map(({ id, name: label }) => <button key={id} type="button" disabled={Boolean(busy)} aria-busy={busy === id} onClick={() => void withProvider(id)}>{busy === id ? <i className="spin" /> : marks[id]}<span>{t("Continue with {name}", { name: label })}</span></button>)}
            {shown === "sign-in" && roomy && <button type="button" disabled={Boolean(busy)} onClick={() => go("phone")}><Icon name="qr" size={21} /><span>{t("Sign in with your phone")}</span></button>}</div>
          <div className="login-or"><span>{t("or")}</span></div>
        </>}
        {shown === "sign-up" && <Field label={t("Your name")} value={name} autoComplete="name" maxLength={60} problem={checked && !name.trim() ? "Enter your name." : ""} onChange={(event) => setName(event.target.value)} />}
        {(shown === "sign-in" || shown === "sign-up" || shown === "forgot") && <Field label={t("Email")} type="email" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete={shown === "sign-up" ? "email" : "username"} value={email} problem={emailProblem} onChange={(event) => setEmail(event.target.value)} />}
        {shown === "sign-in" && <>
          <PasswordField label={t("Password")} autoComplete="current-password" value={password} problem={checked && !emailProblem && !password ? "Enter your password." : ""} onChange={(event) => setPassword(event.target.value)} />
          <button className="login-link is-end" type="button" onClick={() => go("forgot")}>{t("Forgot password?")}</button>
        </>}
        {(shown === "sign-up" || shown === "recovery") && <PasswordField label={t(shown === "recovery" ? "New password" : "Password")} isNew autoComplete="new-password" value={password} problem={checked && password.length < 12 ? "Use at least 12 letters or numbers." : ""} onChange={(event) => setPassword(event.target.value)} />}

        {shown === "code" && <>
          {useBackup
            ? <Field label="Backup code" key="backup" autoFocus autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} maxLength={12} onChange={(event) => { setCode(event.target.value); setProblem(""); }} />
            : <CodeInput label="Authenticator code" autoFocus value={code} wrong={Boolean(problem)} busy={busy === "form"} onChange={(digits) => { setCode(digits); if (digits) setProblem(""); }} onDone={(digits) => void verify(digits)} />}
          {mfaByApp && <label className="login-trust"><span>{t("Trust this device for 30 days")}</span><input type="checkbox" role="switch" checked={trust} onChange={(event) => setTrust(event.target.checked)} /></label>}
        </>}

        {shown === "sent" && sent && <>
          <p>We sent a link to <b>{sent.to}</b>. {sent.kind === "confirm" ? "Open it to finish making your account." : "Open it to choose a new password."}</p>
          <p className="login-quiet">{t("Nothing there? Look in Spam too.")}</p>
        </>}

        {shown === "phone" && <Suspense fallback={<i className="spin" />}><LinkSignIn onSignedIn={onPhone} /></Suspense>}

        {told}
        {action && <button className="login-submit" type="submit" aria-busy={busy === "form"} disabled={Boolean(busy)}>{busy === "form" ? <i className="spin" /> : t(action)}</button>}
        {shown === "sent" && <button className="login-submit is-soft" type="button" disabled={wait > 0 || Boolean(busy)} onClick={() => void sendAgain()}>{wait > 0 ? t("Send again in {seconds} s", { seconds: wait }) : t("Send again")}</button>}

        {shown === "code" && mfaByApp && (lost
          ? <div className="login-lost"><p>No phone and no backup codes? INChat can turn two-step sign-in off after three days. Your signed-in devices are told and can stop it.</p><div><button type="button" className="login-link" onClick={() => setLost(false)}>Not now</button><button type="button" className="login-link" disabled={Boolean(busy)} onClick={() => void askRecovery()}>Start the three days</button></div></div>
          : <div className="login-pair"><button className="login-link" type="button" onClick={() => { setUseBackup((on) => !on); setCode(""); setProblem(""); }}>{t(useBackup ? "Use the app code" : "Use a backup code")}</button><button className="login-link" type="button" onClick={() => setLost(true)}>{t("I lost my phone")}</button></div>)}

        <p className="login-foot">
          {shown === "sign-in" && <>{t("New here? ")}<button type="button" onClick={() => go("sign-up")}>{t("Create account")}</button></>}
          {shown === "sign-up" && <>{t("Have an account? ")}<button type="button" onClick={() => go("sign-in")}>{t("Sign in")}</button></>}
          {(shown === "forgot" || shown === "sent" || shown === "phone") && <button type="button" onClick={() => go("sign-in")}>{t("Back to sign in")}</button>}
          {(shown === "code" || shown === "recovery") && <button type="button" onClick={() => { setCode(""); setProblem(""); setUseBackup(false); setLost(false); onCancelMfa(); }}>{t("Cancel")}</button>}
        </p>
      </div>
    </form>
  </main>;
}
