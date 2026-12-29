import { Suspense, lazy, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Logo } from "../Brand/Logo";
import { ThemeToggle } from "../Layout/ThemeToggle";
import { CodeInput } from "../Form/CodeInput";
import { Field, PasswordField } from "../Form/Field";
import { Icon } from "../Icon";
import { languages, setLanguage, t } from "../../i18n";
import { usePrefs } from "../../utils/prefs";
import { dayAndTime } from "../../utils/listTime";
import { authenticatorApps } from "../../utils/authenticatorApps";
import { useShortScreenRules } from "../../utils/shortScreens";
import { dialCodes, internationalNumber, isUnconfirmed, loginProviders, showPhone, showPhoneLogin, signInProblem, type Provider } from "../../services/auth";
import { isSupabaseChatMode } from "../../services/chatBackend";

const LinkSignIn = lazy(() => import("./LinkSignIn").then((module) => ({ default: module.LinkSignIn })));

/** "phone" is the picture that another phone scans; "sms" asks for the code that was texted to a number. */
type View = "sign-in" | "sign-up" | "forgot" | "phone" | "sms";
/** An email the app has just sent: a link to confirm a new account, or one to choose a new password. */
type Sent = { to: string; kind: "confirm" | "reset" };

const emailShape = /^\S+@\S+\.\S{2,}$/;
const marks: Record<Provider, ReactNode> = {
  google: <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>,
  azure: <svg viewBox="0 0 21 21" width="19" height="19" aria-hidden="true"><path fill="#F25022" d="M0 0h10v10H0z" /><path fill="#7FBA00" d="M11 0h10v10H11z" /><path fill="#00A4EF" d="M0 11h10v10H0z" /><path fill="#FFB900" d="M11 11h10v10H11z" /></svg>,
};

export function LoginPage({ onLogin, onProvider, onPhone, onSendCode, onVerifyCode, onResetPassword, onResend, passwordRecovery, onUpdatePassword, mfaPending, mfaByApp, onVerifyMfa, onPasskey, onLostPhone, onCancelMfa, error, darkMode, onToggleTheme }: {
  onLogin: (name: string, email: string, password: string, mode: "sign-in" | "sign-up") => Promise<"confirm" | void>;
  /** Signs in with a key that a phone has let this computer have. */
  onPhone: (key: string) => Promise<void>;
  onProvider: (provider: Provider) => Promise<void>;
  /** Texts a six-digit code to a number (+919876543210). A new account is made only when `create` is true. */
  onSendCode: (phone: string, create: boolean, name: string) => Promise<void>;
  /** Signs in with that code, and makes the account the first time. */
  onVerifyCode: (phone: string, code: string, name: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  /** Sends the "confirm your email" link again. */
  onResend: (email: string) => Promise<void>;
  passwordRecovery: boolean;
  onUpdatePassword: (password: string) => Promise<string>;
  mfaPending: boolean;
  /** The code comes from INChat's own two-step sign-in, which also takes backup codes. */
  mfaByApp: boolean;
  onVerifyMfa: (code: string, trust: boolean) => Promise<void>;
  /** Asks for a kept fingerprint or face; false when there is none. */
  onPasskey: (trust: boolean) => Promise<boolean>;
  onLostPhone: () => Promise<{ done: boolean; readyAt?: string }>;
  onCancelMfa: () => void;
  error: string;
  darkMode: boolean;
  onToggleTheme: (x: number, y: number) => void;
}) {
  useShortScreenRules();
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
  // Email or a phone number, on the sign-in and the create-account pages.
  const [how, setHow] = useState<"email" | "phone">("email");
  const [dial, setDial] = useState(dialCodes[0].code);
  const [number, setNumber] = useState("");
  const [texted, setTexted] = useState("");
  const [from, setFrom] = useState<"sign-in" | "sign-up">("sign-in");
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
    setNote(t("Sent again."));
  });
  const withProvider = async (id: Provider) => { if (!await run(id, () => onProvider(id))) setBusy(""); };
  const emailProblem = checked && !emailShape.test(email.trim()) ? email.trim() ? t("That email address does not look right.") : t("Enter your email address.") : "";
  const verify = async (text = code) => {
    if (!await run("form", () => onVerifyMfa(text, trust))) setCode("");
  };
  // A fingerprint or face that was kept on another device comes first; the code is there beside it.
  const [byFinger, setByFinger] = useState(false);
  const [apps, setApps] = useState(false);
  const askedFinger = useRef(false);
  const askFinger = async (quietly: boolean) => {
    if (quietly) {
      // The person has just typed the password. If the phone refuses to ask without a tap, the button is there.
      try { await onPasskey(trust); } catch (cause) { if ((cause as { code?: string }).code === "passkey") setByFinger(true); }
      return;
    }
    await run("form", async () => { if (!await onPasskey(trust)) setByFinger(false); });
  };
  useEffect(() => {
    if (shown !== "code" || !mfaByApp) { askedFinger.current = false; setByFinger(false); setApps(false); return; }
    if (askedFinger.current) return;
    askedFinger.current = true;
    void askFinger(true);
  }, [shown, mfaByApp]); // eslint-disable-line react-hooks/exhaustive-deps
  const phoneApps = authenticatorApps(navigator.userAgent);
  const pasteCode = () => void navigator.clipboard.readText().then((copied) => {
    const digits = copied.replace(/\D/g, "");
    if (digits.length !== 6) { setProblem(t("No six-digit code has been copied.")); return; }
    setCode(digits);
    void verify(digits);
  }, () => setProblem(t("Pasting was not allowed. Type the code.")));
  // The Phone choice is hidden while showPhoneLogin is false (services/auth.ts); the code for it stays.
  const phoneChoice = showPhoneLogin && !isSupabaseChatMode;
  const phoneForm = phoneChoice && how === "phone" && (shown === "sign-in" || shown === "sign-up");
  const typedNumber = internationalNumber(dial, number);
  const numberProblem = phoneForm && checked && !typedNumber ? number.trim() ? t("That phone number does not look right.") : t("Enter your phone number.") : "";
  // The six digits that were texted. Wrong ones are told and cleared so that they can be typed again.
  const verifyText = async (text = code) => {
    if (text.length !== 6) { setProblem(t("Enter the six digits from the text message.")); return; }
    await run("form", () => onVerifyCode(texted, text, name.trim()));
    setCode("");
  };
  const sendCodeAgain = () => run("form", async () => {
    await onSendCode(texted, from === "sign-up", name.trim());
    setWait(30);
    setNote(t("Sent again."));
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (shown === "code") { void verify(); return; }
    if (shown === "sms") { void verifyText(); return; }
    if (phoneForm && (shown === "sign-in" || shown === "sign-up")) {
      setChecked(true);
      if (!typedNumber || (shown === "sign-up" && !name.trim())) return;
      const create = shown === "sign-up";
      void run("form", async () => {
        await onSendCode(typedNumber, create, name.trim());
        setTexted(typedNumber);
        setFrom(shown);
        setCode("");
        setChecked(false);
        setWait(30);
        setView("sms");
      });
      return;
    }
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
        setNote(t("Confirm your email address to sign in."));
        return;
      }
      mailed("confirm", address);
      setPassword("");
    });
  };
  const askRecovery = () => run("form", async () => {
    const answer = await onLostPhone();
    setLost(false);
    setNote(answer.done ? t("Two-step sign-in is now off. Sign in again.") : t("Request saved. To keep you safe it takes three days. Come back after {when} and choose this again.", { when: answer.readyAt ? dayAndTime(new Date(answer.readyAt), { day: "numeric", month: "long" }, language) : t("three days") }));
  });

  const heading = { "sign-in": "Welcome to INChat", "sign-up": "Create your account", forgot: "Forgot your password?", phone: "Sign in with your phone", sms: "Enter the code", sent: "Check your email", recovery: "Choose a new password", code: useBackup ? "Enter a backup code" : "Enter your code" }[shown];
  const lead = { "sign-in": "", "sign-up": "", forgot: "We will email you a link to choose a new one.", phone: "", sms: "", sent: "", recovery: "Use at least 12 letters or numbers.", code: useBackup ? "Each of the codes you saved works once." : "Open your authenticator app and type the six digits." }[shown];
  const action = { "sign-in": phoneForm ? "Send code" : "Sign in", "sign-up": phoneForm ? "Send code" : "Create account", forgot: "Send the link", phone: "", sms: "Verify", sent: "", recovery: "Save new password", code: "Verify" }[shown];
  // What came back in the address bar was read before the Telugu words arrived, so it is said here.
  const message = problem || (shown === "sign-in" ? t(error) : "");
  const [linkBefore, linkAfter = ""] = t("We sent a link to {email}.").split("{email}");
  const told = <>
    {message && <div className="login-error" role="alert">{message}</div>}
    {note && <div className="login-note" role="status">{note}</div>}
  </>;

  return <main className="login-screen">
    <div className="login-lamp"><ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} /></div>
    <div className="login-language" role="group" aria-label={t("Language")}>{languages.map((item) => <button type="button" key={item.id} aria-pressed={language === item.id} onClick={() => setLanguage(item.id)}>{item.name}</button>)}</div>
    <form className="login-card" onSubmit={submit} noValidate aria-busy={Boolean(busy)}>
      {shown === "sent" || shown === "code" || shown === "sms"
        ? <span className={`login-art is-${shown === "sms" ? "code" : shown}`} aria-hidden="true"><i /><Icon name={shown === "sent" ? "mail" : shown === "sms" ? "phone" : "shield"} size={38} /></span>
        : <Logo height={shown === "sign-in" ? 112 : 84} full className="login-logo" />}
      <div className="login-view" key={shown}>
        <h1>{t(heading)}</h1>
        {lead && <p>{t(lead)}</p>}

        {(shown === "sign-in" || shown === "sign-up") && <>
          <div className="login-providers">{loginProviders.map(({ id, name: label }) => <button key={id} type="button" disabled={Boolean(busy)} aria-busy={busy === id} onClick={() => void withProvider(id)}>{busy === id ? <i className="spin" /> : marks[id]}<span>{t("Continue with {name}", { name: label })}</span></button>)}
            {shown === "sign-in" && roomy && <button type="button" disabled={Boolean(busy)} onClick={() => go("phone")}><Icon name="qr" size={21} /><span>{t("Sign in with your phone")}</span></button>}</div>
          <div className="login-or"><span>{t("or")}</span></div>
          {phoneChoice && <div className="login-ways" role="group" aria-label={t("Sign in with")}>
            <button type="button" aria-pressed={how === "email"} disabled={Boolean(busy)} onClick={() => { setHow("email"); setProblem(""); setChecked(false); }}><Icon name="mail" size={18} /><span>{t("Email")}</span></button>
            <button type="button" aria-pressed={how === "phone"} disabled={Boolean(busy)} onClick={() => { setHow("phone"); setProblem(""); setChecked(false); }}><Icon name="phone" size={18} /><span>{t("Phone")}</span></button>
          </div>}
        </>}
        {shown === "sign-up" && <Field label={t("Your name")} value={name} autoComplete="name" maxLength={60} problem={checked && !name.trim() ? t("Enter your name.") : ""} onChange={(event) => setName(event.target.value)} />}
        {phoneForm && <div className="login-phone">
          <select aria-label={t("Country code")} value={dial} onChange={(event) => setDial(event.target.value)}>{dialCodes.map((item) => <option key={item.code} value={item.code}>{`+${item.code} ${t(item.name)}`}</option>)}</select>
          <Field label={t("Phone number")} type="tel" inputMode="tel" autoComplete="tel-national" value={number} problem={numberProblem} onChange={(event) => setNumber(event.target.value)} />
        </div>}
        {!phoneForm && (shown === "sign-in" || shown === "sign-up" || shown === "forgot") && <Field label={t("Email")} type="email" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete={shown === "sign-up" ? "email" : "username"} value={email} problem={emailProblem} onChange={(event) => setEmail(event.target.value)} />}
        {shown === "sign-in" && !phoneForm && <>
          <PasswordField label={t("Password")} autoComplete="current-password" value={password} problem={checked && !emailProblem && !password ? t("Enter your password.") : ""} onChange={(event) => setPassword(event.target.value)} />
          <button className="login-link is-end" type="button" onClick={() => go("forgot")}>{t("Forgot password?")}</button>
        </>}
        {(shown === "recovery" || (shown === "sign-up" && !phoneForm)) && <PasswordField label={t(shown === "recovery" ? "New password" : "Password")} isNew autoComplete="new-password" value={password} problem={checked && password.length < 12 ? t("Use at least 12 letters or numbers.") : ""} onChange={(event) => setPassword(event.target.value)} />}

        {shown === "code" && <>
          {byFinger && <button type="button" className="login-submit is-soft login-finger" disabled={Boolean(busy)} onClick={() => void askFinger(false)}><Icon name="fingerprint" size={22} />{t("Use fingerprint or face")}</button>}
          {useBackup
            ? <Field label={t("Backup code")} key="backup" autoFocus autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} maxLength={12} onChange={(event) => { setCode(event.target.value); setProblem(""); }} />
            : <CodeInput label={t("Authenticator code")} autoFocus value={code} wrong={Boolean(problem)} busy={busy === "form"} onChange={(digits) => { setCode(digits); if (digits) setProblem(""); }} onDone={(digits) => void verify(digits)} />}
          {!useBackup && <div className="login-helpers">
            {phoneApps.length > 0 && <button type="button" aria-expanded={apps} onClick={() => phoneApps.length === 1 ? window.location.assign(phoneApps[0].link) : setApps(!apps)}><Icon name="phone" size={18} />{t("Open my authenticator app")}</button>}
            {typeof navigator.clipboard?.readText === "function" && <button type="button" disabled={Boolean(busy)} onClick={pasteCode}><Icon name="copy" size={18} />{t("Paste the code")}</button>}
          </div>}
          {apps && !useBackup && <div className="login-helpers is-apps">
            {phoneApps.map(({ name, link }) => <a key={name} href={link}>{name}</a>)}
            <small>{t("If its page in Play Store opens, tap Open there. Then come back with the code.")}</small>
          </div>}
          {mfaByApp && <label className="login-trust"><span>{t("Trust this device for 30 days")}</span><input type="checkbox" role="switch" checked={trust} onChange={(event) => setTrust(event.target.checked)} /></label>}
        </>}

        {shown === "sms" && <>
          <p>{t("We texted a six-digit code to")} <b>{showPhone(texted)}</b>.</p>
          <CodeInput label={t("Code from the text message")} autoFocus value={code} wrong={Boolean(problem)} busy={busy === "form"} onChange={(digits) => { setCode(digits); if (digits) setProblem(""); }} onDone={(digits) => void verifyText(digits)} />
        </>}

        {shown === "sent" && sent && <>
          <p>{linkBefore}<b>{sent.to}</b>{linkAfter} {sent.kind === "confirm" ? t("Open it to finish making your account.") : t("Open it to choose a new password.")}</p>
          <p className="login-quiet">{t("Nothing there? Look in Spam too.")}</p>
        </>}

        {shown === "phone" && <Suspense fallback={<i className="spin" />}><LinkSignIn onSignedIn={onPhone} /></Suspense>}

        {told}
        {action && <button className="login-submit" type="submit" aria-busy={busy === "form"} disabled={Boolean(busy)}>{busy === "form" ? <i className="spin" /> : t(action)}</button>}
        {shown === "sent" && <button className="login-submit is-soft" type="button" disabled={wait > 0 || Boolean(busy)} onClick={() => void sendAgain()}>{wait > 0 ? t("Send again in {seconds} s", { seconds: wait }) : t("Send again")}</button>}
        {shown === "sms" && <button className="login-submit is-soft" type="button" disabled={wait > 0 || Boolean(busy)} onClick={() => void sendCodeAgain()}>{wait > 0 ? t("Send again in {seconds} s", { seconds: wait }) : t("Send again")}</button>}

        {shown === "code" && mfaByApp && (lost
          ? <div className="login-lost"><p>{t("No phone and no backup codes? INChat can turn two-step sign-in off after three days. Your signed-in devices are told and can stop it.")}</p><div><button type="button" className="login-link" onClick={() => setLost(false)}>{t("Not now")}</button><button type="button" className="login-link" disabled={Boolean(busy)} onClick={() => void askRecovery()}>{t("Start the three days")}</button></div></div>
          : <div className="login-pair"><button className="login-link" type="button" onClick={() => { setUseBackup((on) => !on); setCode(""); setProblem(""); }}>{t(useBackup ? "Use the app code" : "Use a backup code")}</button><button className="login-link" type="button" onClick={() => setLost(true)}>{t("I lost my phone")}</button></div>)}

        <p className="login-foot">
          {shown === "sign-in" && <>{t("New here? ")}<button type="button" onClick={() => go("sign-up")}>{t("Create account")}</button></>}
          {shown === "sign-up" && <>{t("Have an account? ")}<button type="button" onClick={() => go("sign-in")}>{t("Sign in")}</button></>}
          {(shown === "forgot" || shown === "sent" || shown === "phone") && <button type="button" onClick={() => go("sign-in")}>{t("Back to sign in")}</button>}
          {shown === "sms" && <button type="button" onClick={() => { go(from); setCode(""); }}>{t("Use another number")}</button>}
          {(shown === "code" || shown === "recovery") && <button type="button" onClick={() => { setCode(""); setProblem(""); setUseBackup(false); setLost(false); onCancelMfa(); }}>{t("Cancel")}</button>}
        </p>
      </div>
    </form>
  </main>;
}
