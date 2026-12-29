import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { t } from "../../i18n";
import QRCode from "qrcode";
import { ConfirmSheet, Sheet } from "../Chats/Dialogs";
import { CodeInput } from "../Form/CodeInput";
import { Field, PasswordField } from "../Form/Field";
import { Icon } from "../Icon";
import { Demo } from "../Security/Demo";
import { ApiError, api, linkedKey } from "../../services/api";
import { providers, signInProblem, signInWith, type Provider } from "../../services/auth";
import type { TwoFactorStatus, User } from "../../types";
import { canMakePasskey, deviceName, makePasskey } from "../../services/passkey";
import { dayAndTime } from "../../utils/listTime";
import { getPrefs } from "../../utils/prefs";

const loadSupabase = () => import("../../services/supabase");
const when = (value: string) => dayAndTime(new Date(value), { day: "numeric", month: "long" }, getPrefs().language);
/** Set while the person is away at Google or Microsoft proving who they are. */
const awayKey = "inchat-two-step-away";

/** Settings › Two-step sign-in: an authenticator app, backup codes, trusted devices, and the way back after losing a phone. */
export function TwoFactorSettings({ user, older }: { user: User; older: ReactNode }) {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<"" | "on" | "off" | "renew" | "codes" | "forget" | "finger">("");
  const [removing, setRemoving] = useState<NonNullable<TwoFactorStatus["passkeys"]>[number] | null>(null);
  const [canFinger, setCanFinger] = useState(false);
  useEffect(() => { void canMakePasskey().then(setCanFinger); }, []);
  const [codes, setCodes] = useState<string[]>([]);
  const [back, setBack] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await action(); } catch (cause) { setError(signInProblem(cause)); } finally { setBusy(false); }
  };
  const load = async () => setStatus(await api.twoFactor());
  useEffect(() => {
    void run(load);
    if (!sessionStorage.getItem(awayKey)) return;
    sessionStorage.removeItem(awayKey);
    setBack(true);
    setOpen("on");
  }, []);
  const done = () => { setOpen(""); setCodes([]); setBack(false); void run(load); };

  if (status?.method === "supabase") return <>{older}</>;
  const on = status?.method === "app";
  return <>
    <div className={`secure-hero${on ? " is-on" : ""}`}>
      <Demo kind="why" />
      <strong>{!status ? t("Two-step sign-in") : on ? t("Two-step sign-in is on") : t("Two-step sign-in is off")}</strong>
      <p>{on ? t("A new device needs your password and a code from your phone.") : t("Add a second lock. After your password, INChat asks for a code that only your phone can make.")}</p>
      {status && !on && <button type="button" className="primary-button" onClick={() => setOpen("on")}><Icon name="shield" size={20} />{t("Turn on")}</button>}
    </div>

    {on && status.recoveryAt && <div className="secure-alert" role="alert">
      <p><strong>{t("Someone asked to turn this off without a code.")}</strong> {t("It turns off on {date}. If that was not you, stop it and change your password.", { date: when(status.recoveryAt) })}</p>
      <button type="button" className="danger-button" disabled={busy} onClick={() => void run(async () => setStatus(await api.cancelRecovery(user.id)))}>{t("Stop it")}</button>
    </div>}

    {on && <>
      <button type="button" className="setting-row setting-row-action" onClick={() => setOpen("renew")}>
        <span className="setting-icon"><Icon name="key" size={19} /></span>
        <span className="setting-copy"><strong>{t("Backup codes")}</strong><small>{status.codesLeft === 0 ? t("None left. Make new ones now.") : t("{count} of 10 left. Each lets you in once without your phone.", { count: status.codesLeft })}</small></span><Icon name="chevron" size={18} className="setting-chevron" />
      </button>
      <h2 className="settings-subheading">{t("Fingerprint or face")}</h2>
      {status.passkeys?.map((one) => <div className="setting-row" key={one.id}>
        <span className="setting-icon"><Icon name="fingerprint" size={19} /></span>
        <span className="setting-copy"><strong>{one.name}</strong><small>{one.usedAt ? t("Last used {date}", { date: when(one.usedAt) }) : t("Added {date}", { date: when(one.createdAt) })}</small></span>
        <button type="button" className="row-button" aria-label={t("Remove {name}", { name: one.name })} disabled={busy} onClick={() => setRemoving(one)}>{t("Remove")}</button>
      </div>)}
      {canFinger && <button type="button" className="tg-row" onClick={() => setOpen("finger")}><Icon name="plus" size={20} /><span>{t("Add this device")}</span></button>}
      <p className="settings-hint">{t("On a new phone with the same Google or Apple account, your finger or face can take the place of the code. The code works too.")}</p>
      {status.trusted.length > 0 && <h2 className="settings-subheading">{t("Devices that skip the code")}</h2>}
      {status.trusted.map((device) => <div className="setting-row" key={device.id}>
        <span className="setting-icon"><Icon name="devices" size={19} /></span>
        <span className="setting-copy"><strong>{device.agent}{device.current ? ` · ${t("This device")}` : ""}</strong><small>{t("Until {date}", { date: when(device.expiresAt) })}</small></span>
        <button type="button" className="row-button" disabled={busy} onClick={() => void run(async () => setStatus(await api.forgetTrustedDevice(user.id, device.id)))}>{t("Remove")}</button>
      </div>)}
      {status.trusted.length > 1 && <button type="button" className="tg-row is-danger" onClick={() => setOpen("forget")}><Icon name="devices" size={20} /><span>{t("Ask every device again")}</span></button>}
      <button type="button" className="tg-row is-danger" onClick={() => setOpen("off")}><Icon name="clear" size={20} /><span>{t("Turn off two-step sign-in")}</span></button>
    </>}
    {error && <p className="feed-error" role="alert">{error}</p>}

    {open === "on" && <TurnOn user={user} straight={back} onClose={done} />}
    {open === "finger" && <AskCode title={t("Add fingerprint or face")} text={t("Type the code your authenticator app shows now. Then your phone asks for your finger or face.")} icon="fingerprint" action={t("Continue")} backup onClose={() => setOpen("")} onCode={async (code) => {
      const { publicKey } = await api.passkeyOptions(user.id, code);
      setStatus(await api.addPasskey(user.id, await makePasskey(publicKey), await deviceName()));
      setOpen("");
    }} />}
    {removing && <ConfirmSheet title={t("Remove {name}?", { name: removing.name })} icon="fingerprint" message={t("It can no longer be used to sign in. The code of your authenticator app still works.")} action={t("Remove")} onClose={() => setRemoving(null)} onConfirm={() => void run(async () => setStatus(await api.removePasskey(user.id, removing.id)))} />}
    {open === "codes" && <BackupCodes user={user} codes={codes} onClose={done} />}
    {open === "off" && <AskCode title={t("Turn off two-step sign-in?")} text={t("Type the code your authenticator app shows now.")} icon="shield" action={t("Turn off")} danger backup onClose={() => setOpen("")} onCode={async (code) => { await api.disableTwoFactor(user.id, code); done(); }} />}
    {open === "renew" && <AskCode title={t("Make new backup codes?")} text={t("The old ones stop working. Type the code your authenticator app shows now.")} icon="key" action={t("Make new codes")} onClose={() => setOpen("")} onCode={async (code) => { setCodes((await api.newBackupCodes(user.id, code)).codes); setOpen("codes"); }} />}
    {open === "forget" && <ConfirmSheet icon="devices" title={t("Ask every device again?")} message={t("Each device asks for a code the next time someone signs in on it.")} action={t("Ask again")} onClose={() => setOpen("")} onConfirm={() => void run(async () => setStatus(await api.forgetTrustedDevice(user.id, "all")))} />}
  </>;
}

/** Four steps: who you are, the authenticator app, its first code, the backup codes. */
function TurnOn({ user, straight, onClose }: { user: User; straight: boolean; onClose: () => void }) {
  const [step, setStep] = useState<"why" | "confirm" | "scan" | "code" | "codes">("why");
  const [ways, setWays] = useState<{ password: boolean; by: Provider[] }>({ password: true, by: [] });
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const onPhone = window.matchMedia("(pointer: coarse)").matches;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await action(); return true; } catch (cause) { setError(signInProblem(cause)); return false; } finally { setBusy(false); }
  };
  const begin = async (proof?: string) => {
    try {
      const made = await api.setUpTwoFactor(user.id, proof);
      setSetup({ ...made, qr: await QRCode.toDataURL(made.uri, { margin: 1, width: 440 }) });
      setStep("scan");
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.code !== "confirm_identity" || proof) throw cause;
      setStep("confirm");
    }
  };
  useEffect(() => {
    if (straight) void run(() => begin());
    if (linkedKey()) return;
    // Someone who came in with Google or Microsoft may have no password to type.
    void loadSupabase().then(({ supabase }) => supabase.auth.getSession()).then(({ data }) => {
      const known = (data.session?.user.app_metadata.providers ?? []) as string[];
      const by = providers.map(({ id }) => id).filter((id) => known.includes(id));
      setWays({ password: !by.length || known.includes("email"), by });
    }).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const check = (digits: string) => run(async () => {
    setCodes((await api.enableTwoFactor(user.id, digits)).codes);
    setStep("codes");
  }).then((ok) => { if (!ok) setCode(""); });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === "why") void run(() => begin());
    else if (step === "confirm") void run(async () => (await loadSupabase()).proveIt(user.email, password, (proof) => begin(proof)));
    else if (step === "scan") setStep("code");
    else if (step === "code" && code.length === 6) void check(code);
  };
  const leaveFor = (id: Provider) => run(async () => {
    sessionStorage.setItem(awayKey, "1");
    await signInWith(id, `${window.location.origin}/?open=two-step`, user.email).catch((cause: unknown) => { sessionStorage.removeItem(awayKey); throw cause; });
  });
  if (step === "codes") return <BackupCodes user={user} codes={codes} first onClose={onClose} />;

  const at = step === "scan" ? 1 : step === "code" ? 2 : 0;
  const words = {
    why: [t("A second lock"), t("Someone who learns your password still cannot get in. They would need the code from your phone too. This takes about a minute.")],
    confirm: [t("Is it you?"), ways.password ? t("Type your password once more.") : t("Sign in once more to go on.")],
    scan: [t("Add INChat to your authenticator app"), onPhone ? t("Open it from here, or copy the key and add it by hand.") : t("Open the app on your phone, choose “add” and scan this picture.")],
    code: [t("Type the code"), t("The app now shows six digits for INChat. They change every half minute.")],
  }[step];
  return <Sheet title={t("Two-step sign-in")} className="steps-sheet" onClose={onClose}>
    <Steps at={at} />
    <form className="steps-page" key={step} onSubmit={submit}>
      <Demo kind={step === "scan" ? "scan" : step === "code" ? "code" : "why"} />
      <strong className="question-title">{words[0]}</strong>
      <p className="question-text">{words[1]}</p>

      {step === "confirm" && <div className="steps-fields">
        {ways.password && <PasswordField label={t("Password")} autoFocus autoComplete="current-password" value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} />}
        {ways.by.map((id) => <button type="button" key={id} className="soft-button" disabled={busy} onClick={() => void leaveFor(id)}>{t("Continue with {name}", { name: providers.find((provider) => provider.id === id)!.name })}</button>)}
      </div>}
      {step === "scan" && setup && <div className="steps-fields">
        {onPhone && <a className="primary-button" href={setup.uri}><Icon name="phone" size={20} />{t("Open my authenticator app")}</a>}
        <img className="steps-qr" src={setup.qr} alt={t("Picture to scan with your authenticator app")} width={176} height={176} />
        <button type="button" className="steps-key" aria-label={t("Copy the key")} onClick={() => void navigator.clipboard?.writeText(setup.secret).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); })}><code>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code><span>{copied ? t("Copied") : t("Copy key")}<Icon name={copied ? "check" : "copy"} size={17} /></span></button>
        <p className="tg-hint">{t("No such app yet? Your phone’s app store has free ones. Search for “authenticator”.")}</p>
      </div>}
      {step === "code" && <CodeInput label={t("Code from your authenticator app")} autoFocus value={code} wrong={Boolean(error)} busy={busy} onChange={(digits) => { setCode(digits); if (digits) setError(""); }} onDone={(digits) => void check(digits)} />}

      {error && <p className="feed-error" role="alert">{error}</p>}
      <div className="tg-sheet-actions">
        <button type="button" onClick={() => step === "code" ? setStep("scan") : onClose()}>{step === "code" ? t("Back") : t("Not now")}</button>
        {(step !== "confirm" || ways.password) && <button type="submit" className="is-primary" aria-busy={busy} disabled={busy || step === "confirm" && !password || step === "code" && code.length < 6}>{busy ? <i className="spin" /> : step === "why" ? t("Start") : step === "code" ? t("Check") : t("Next")}</button>}
      </div>
    </form>
  </Sheet>;
}

const Steps = ({ at }: { at: number }) => <div className="steps-bar" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={at + 1} aria-label={t("Progress")}>{[0, 1, 2, 3].map((step) => <i key={step} className={step < at ? "is-done" : step === at ? "is-now" : ""} />)}</div>;

/** The codes are shown once, so leaving without keeping them is asked about first. */
function BackupCodes({ user, codes, first = false, onClose }: { user: User; codes: string[]; first?: boolean; onClose: () => void }) {
  const [kept, setKept] = useState("");
  const [asking, setAsking] = useState(false);
  const save = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([`${t("INChat backup codes for {email}", { email: user.email })}\n${t("Each code works once. Keep them somewhere safe.")}\n\n${codes.join("\n")}\n`], { type: "text/plain" }));
    link.download = "INChat backup codes.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setKept("saved");
  };
  return <>
    <Sheet title={first ? t("Two-step sign-in is on") : t("New backup codes")} className="steps-sheet" onClose={() => kept ? onClose() : setAsking(true)}>
      {first && <Steps at={3} />}
      <div className="steps-page">
        <Demo kind="codes" />
        <strong className="question-title">{t("Keep these codes")}</strong>
        <p className="question-text">{t("If you lose your phone, each one lets you in once. They are shown only now.")}</p>
        <div className="steps-codes">{codes.map((item) => <code key={item}>{item}</code>)}</div>
        <div className="steps-pair">
          <button type="button" className="soft-button" onClick={() => void navigator.clipboard?.writeText(codes.join("\n")).then(() => setKept("copied"))}><Icon name={kept === "copied" ? "check" : "copy"} size={18} />{kept === "copied" ? t("Copied") : t("Copy")}</button>
          <button type="button" className="soft-button" onClick={save}><Icon name={kept === "saved" ? "check" : "download"} size={18} />{kept === "saved" ? t("Saved") : t("Download")}</button>
        </div>
        <div className="tg-sheet-actions"><button type="button" className="is-primary" onClick={onClose}>{t("I have kept them")}</button></div>
      </div>
    </Sheet>
    {asking && <ConfirmSheet icon="key" danger={false} title={t("Close without the codes?")} message={t("You cannot see them again. Without them, a lost phone means waiting three days to get back in.")} action={t("Close")} onClose={() => setAsking(false)} onConfirm={onClose} />}
  </>;
}

/** One code, for something that needs care. */
function AskCode({ title, text, icon, action, danger = false, backup = false, onCode, onClose }: { title: string; text: string; icon: "shield" | "key" | "fingerprint"; action: string; danger?: boolean; backup?: boolean; onCode: (code: string) => Promise<void>; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [byBackup, setByBackup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (text: string) => {
    setBusy(true);
    setError("");
    try { await onCode(text.trim()); } catch (cause) { setError(signInProblem(cause)); setCode(""); setBusy(false); }
  };
  return <Sheet title={title} question onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); if (!busy && code) void send(code); }}>
      <span className={`question-icon${danger ? " is-danger" : ""}`} aria-hidden="true"><Icon name={icon} size={26} /></span>
      <strong className="question-title">{title}</strong>
      <p className="question-text">{byBackup ? t("Type one of the backup codes you kept.") : text}</p>
      {byBackup
        ? <Field label={t("Backup code")} autoFocus autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={12} value={code} onChange={(event) => { setCode(event.target.value); setError(""); }} />
        : <CodeInput label={t("Code from your authenticator app")} autoFocus value={code} wrong={Boolean(error)} busy={busy} onChange={(digits) => { setCode(digits); if (digits) setError(""); }} onDone={danger ? undefined : (digits) => void send(digits)} />}
      {backup && <button type="button" className="login-link" onClick={() => { setByBackup((on) => !on); setCode(""); setError(""); }}>{byBackup ? t("Use the app code") : t("Use a backup code")}</button>}
      {error && <p className="feed-error" role="alert">{error}</p>}
      <div className="tg-sheet-actions">
        <button type="button" onClick={onClose}>{t("Cancel")}</button>
        <button type="submit" className={danger ? "is-danger" : "is-primary"} aria-busy={busy} disabled={busy || code.length < (byBackup ? 8 : 6)}>{busy ? <i className="spin" /> : action}</button>
      </div>
    </form>
  </Sheet>;
}
