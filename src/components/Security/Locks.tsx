// The screens of the locks on chats and pages (utils/locks.ts): the one that stands in front of what is locked, and the
// steps that choose a number, a password, a fingerprint or a face.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { t } from "../../i18n";
import { fingerReady } from "../../utils/lock";
import { addLockFinger, openItem, setCode, tryCode, tryLockFinger, useLocks, type CodeKind } from "../../utils/locks";
import { buzz, mayMove } from "../../utils/prefs";
import { ConfirmSheet } from "../Chats/Dialogs";
import { PasswordField } from "../Form/Field";
import { Icon } from "../Icon";
import { PasscodePad, PasscodePage, useWait, waitWords } from "./Passcode";

/** Asks for the number, the password, or the finger. */
export function LockAsk({ title, note = "", asks = false, onPass }: { title: string; note?: ReactNode; /** The finger is asked for at once. */ asks?: boolean; onPass: () => void }) {
  const locks = useLocks();
  const left = useWait(locks.waitUntil);
  const [reader, setReader] = useState(false);
  const [word, setWord] = useState("");
  const [state, setState] = useState<"" | "busy" | "wrong">("");
  const passed = useRef(false);
  const pass = () => { if (!passed.current) { passed.current = true; onPass(); } };
  const finger = () => void tryLockFinger().then((right) => { if (right) pass(); });
  useEffect(() => {
    if (!locks.finger) return;
    void fingerReady().then(setReader);
    // A browser that wants a tap first simply says no; the button is there.
    if (asks && !document.hidden) finger();
  }, [locks.finger]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = left > 0 ? waitWords(left) : locks.left < 4 ? t(locks.left === 1 ? "{count} try left" : "{count} tries left", { count: locks.left }) : note;
  if (locks.kind === "pin") return <PasscodePad title={title} length={locks.length} stopped={left > 0} note={said} onFull={async (code) => { const right = await tryCode(code); if (right) pass(); return right; }}
    corner={reader && <button type="button" className="is-plain" aria-label={t("Open with fingerprint or face")} onClick={finger}><Icon name="fingerprint" size={30} /></button>} />;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!word || left > 0 || state === "busy") return;
    setState("busy");
    if (await tryCode(word)) { pass(); return; }
    buzz([40, 60, 40]);
    setWord("");
    setState("wrong");
  };
  return <form className="lock-word" onSubmit={(event) => void submit(event)}>
    <strong>{title}</strong>
    <PasswordField label={t("Password")} value={word} autoComplete="off" autoFocus={asks} disabled={left > 0} problem={state === "wrong" && !left ? t("That is not it. Try again.") : ""} onChange={(event) => { setWord(event.target.value); if (state === "wrong") setState(""); }} />
    {said && <p role="status">{said}</p>}
    <button type="submit" className="primary-button" disabled={!word || left > 0 || state === "busy"}>{t("Open")}</button>
    {reader && <button type="button" className="soft-button" onClick={finger}><Icon name="fingerprint" size={20} />{t("Open with fingerprint or face")}</button>}
  </form>;
}

/** Stands in the place of a locked chat or page; nothing of what is behind it is drawn. */
export function LockGate({ item, title, asks, chat = false, onBack, onForgot }: { item: string; title: string; asks: boolean; chat?: boolean; onBack?: () => void; onForgot: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [forgot, setForgot] = useState(false);
  const pass = () => {
    if (!mayMove("interface")) { openItem(item); return; }
    setLeaving(true);
    window.setTimeout(() => openItem(item), 170);
  };
  return <section className={`${chat ? "conversation-panel " : ""}lock-gate${leaving ? " is-leaving" : ""}`} aria-label={title}>
    {onBack && <button type="button" className="icon-button lock-gate-back" aria-label={t("Back")} onClick={onBack}><Icon name="back" size={24} /></button>}
    <div className="lock-gate-body">
      <span className="lock-gate-mark" aria-hidden="true"><Icon name="lock" size={30} /></span>
      <LockAsk key={item} title={title} asks={asks} onPass={pass} />
      <button type="button" className="login-link" onClick={() => setForgot(true)}>{t("Forgot it?")}</button>
    </div>
    {forgot && <ConfirmSheet icon="logout" title={t("Sign out of INChat?")} message={t("That removes your chat and page locks from this device. Sign in again to see your chats. Nothing is deleted.")} action={t("Sign out")} onClose={() => setForgot(false)} onConfirm={onForgot} />}
  </section>;
}

/** Chooses a number or a password, the same again, and then the finger if this device has a reader. */
export function LockSetup({ name, onDone, onClose }: { name: string; onDone: () => void; onClose: () => void }) {
  const locks = useLocks();
  const [step, setStep] = useState<"new" | "again" | "finger">("new");
  const [kind, setKind] = useState<CodeKind>("pin");
  const [length, setLength] = useState(4);
  const [first, setFirst] = useState("");
  const [word, setWord] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [reader, setReader] = useState(false);
  useEffect(() => { void fingerReady().then(setReader); }, []);
  const keep = async (code: string) => {
    await setCode(kind, code);
    if (reader && !locks.finger) setStep("finger"); else onDone();
  };
  const full = async (code: string) => {
    if (step === "new") { setFirst(code); setNote(""); setStep("again"); return true; }
    if (code !== first) { setNote(t("They are not the same. Choose one again.")); setFirst(""); window.setTimeout(() => setStep("new"), 560); return false; }
    await keep(code);
    return true;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step === "new") { if (word.length < 6) { setProblem(t("Use at least 6 characters.")); return; } setFirst(word); setWord(""); setProblem(""); setStep("again"); return; }
    if (word !== first) { setProblem(t("They are not the same. Choose one again.")); setWord(""); setFirst(""); setStep("new"); return; }
    void keep(word);
  };
  const useFinger = () => { setProblem(""); void addLockFinger(name).then(onDone, () => setProblem(t("Your device did not add it. Check that a screen lock with fingerprint or face is set up, then try again."))); };
  const change = (to: CodeKind) => { setKind(to); setStep("new"); setFirst(""); setWord(""); setNote(""); setProblem(""); };
  return <PasscodePage onClose={step === "finger" ? onDone : onClose}>
    {step === "finger" ? <div className="lock-word">
      <span className="lock-gate-mark" aria-hidden="true"><Icon name="fingerprint" size={34} /></span>
      <strong>{t("Open with fingerprint or face too?")}</strong>
      <p>{t("Your device asks for it. The number or password always works too.")}</p>
      {problem && <p className="feed-error" role="alert">{problem}</p>}
      <button type="button" className="primary-button" onClick={useFinger}>{t("Use it")}</button>
      <button type="button" className="login-link" onClick={onDone}>{t("Not now")}</button>
    </div> : <>
      <div className="seg-tabs lock-kinds" role="tablist" aria-label={t("What opens it")}>
        <button type="button" role="tab" aria-selected={kind === "pin"} onClick={() => change("pin")}>{t("Number")}</button>
        <button type="button" role="tab" aria-selected={kind === "password"} onClick={() => change("password")}>{t("Password")}</button>
      </div>
      {kind === "pin" ? <PasscodePad key={step + length} length={length} onFull={full} title={step === "again" ? t("The same again") : t("Choose a number")}
        note={note || (step === "new" ? <button type="button" className="login-link" onClick={() => setLength(length === 4 ? 6 : 4)}>{t(length === 4 ? "Use six digits" : "Use four digits")}</button> : "")} />
        : <form className="lock-word" key={step} onSubmit={submit}>
          <strong>{step === "again" ? t("The same again") : t("Choose a password")}</strong>
          <PasswordField label={t("Password")} value={word} autoFocus autoComplete="new-password" isNew={step === "new"} problem={problem} onChange={(event) => { setWord(event.target.value); setProblem(""); }} />
          <button type="submit" className="primary-button" disabled={!word}>{step === "again" ? t("Done") : t("Next")}</button>
        </form>}
      <p className="settings-hint">{t("One number or password opens all your locked chats and pages. It stays on this device.")}</p>
    </>}
  </PasscodePage>;
}
