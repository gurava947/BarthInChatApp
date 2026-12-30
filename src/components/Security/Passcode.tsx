import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { buzz } from "../../utils/prefs";
import { createPortal } from "react-dom";
import { Logo } from "../Brand/Logo";
import { ConfirmSheet } from "../Chats/Dialogs";
import { Icon } from "../Icon";
import { fingerReady, triesLeft, tryFinger, tryPasscode, useLock } from "../../utils/lock";
import { useLayer } from "../../utils/layers";
import { useShortScreenRules } from "../../utils/shortScreens";

/** Dots and a keypad. `onFull` gets the whole code and answers whether it was accepted. */
export function PasscodePad({ title, note = "", length, stopped = false, corner, onFull }: {
  title: string; note?: ReactNode; length: number; stopped?: boolean; corner?: ReactNode; onFull: (code: string) => Promise<boolean> | boolean;
}) {
  useShortScreenRules();
  const [code, setCode] = useState("");
  const [state, setState] = useState<"" | "busy" | "wrong">("");
  const now = useRef({ code: "", state: "" as "" | "busy" | "wrong" });
  now.current = { code, state };
  const press = (digit: string) => {
    if (stopped || now.current.state === "busy") return;
    const next = `${now.current.state === "wrong" ? "" : now.current.code}${digit}`.slice(0, length);
    now.current = { code: next, state: "" };
    setCode(next);
    setState("");
    buzz(8);
    if (next.length < length) return;
    now.current.state = "busy";
    setState("busy");
    // A moment for the last dot to fill in.
    window.setTimeout(() => void Promise.resolve(onFull(next)).then((ok) => {
      if (ok) { setCode(""); setState(""); return; }
      buzz([40, 60, 40]);
      setState("wrong");
      window.setTimeout(() => { if (now.current.state === "wrong") { setCode(""); setState(""); } }, 520);
    }), 130);
  };
  const back = () => { if (now.current.state !== "busy") { setCode(now.current.code.slice(0, -1)); setState(""); } };
  const keys = useRef({ press, back });
  keys.current = { press, back };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Beside a locked chat somebody may be typing in the search box.
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as Element | null)?.closest?.("input, textarea")) return;
      if (/^\d$/.test(event.key)) keys.current.press(event.key);
      else if (event.key === "Backspace") keys.current.back();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return <div className={`passcode${state ? ` is-${state}` : ""}`}>
    <strong>{title}</strong>
    <div className="passcode-dots" role="img" aria-label={t("{count} of {total} digits", { count: code.length, total: length })}>{Array.from({ length }, (_, at) => <i key={at} className={at < code.length ? "is-full" : ""} />)}</div>
    <p role="status">{note}</p>
    <div className="passcode-keys">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => <button type="button" key={digit} disabled={stopped} onClick={() => press(digit)}>{digit}</button>)}
      <span>{corner}</span>
      <button type="button" disabled={stopped} onClick={() => press("0")}>0</button>
      <button type="button" className="is-plain" aria-label={t("Delete the last digit")} onClick={back}><Icon name="backspace" size={26} /></button>
    </div>
  </div>;
}

/** A passcode page over everything else, for choosing or confirming one. */
export function PasscodePage({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useLayer(onClose);
  useShortScreenRules();
  return createPortal(<div className="lock-screen is-page" role="dialog" aria-modal="true" aria-label={t("Passcode")}>
    <button type="button" className="icon-button lock-close" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={24} /></button>
    {children}
  </div>, document.querySelector(".app-shell") ?? document.body);
}

/** Seconds until the next try, counted down. */
export function useWait(waitUntil: number) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000)));
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000)));
    tick();
    if (waitUntil <= Date.now()) return;
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [waitUntil]);
  return left;
}
export const waitWords = (left: number) => t("Too many tries. Wait {time}.", { time: left > 90 ? t("{count} minutes", { count: Math.ceil(left / 60) }) : t("{count} s", { count: left }) });

/** What is shown instead of INChat while it is locked. */
export function LockScreen({ onForgot }: { onForgot: () => void }) {
  const lock = useLock();
  useShortScreenRules();
  const left = useWait(lock.waitUntil);
  const [asking, setAsking] = useState(false);
  const [finger, setFinger] = useState(false);
  useEffect(() => {
    if (!lock.finger) return;
    void fingerReady().then(setFinger);
    // Asked for at once; a browser that wants a tap first simply says no.
    if (!document.hidden) void tryFinger();
  }, [lock.finger]);
  const tries = triesLeft();
  return <main className="lock-screen">
    <Logo height={72} full className="lock-logo" />
    <PasscodePad title={t("Enter your passcode")} length={lock.length} stopped={left > 0} onFull={(code) => tryPasscode(code)}
      note={left > 0 ? waitWords(left) : tries < 4 ? t(tries === 1 ? "{count} try left" : "{count} tries left", { count: tries }) : ""}
      corner={finger && <button type="button" className="is-plain" aria-label={t("Open with fingerprint or face")} onClick={() => void tryFinger()}><Icon name="fingerprint" size={30} /></button>} />
    <button type="button" className="login-link" onClick={() => setAsking(true)}>{t("Forgot your passcode?")}</button>
    {asking && <ConfirmSheet icon="logout" title={t("Sign out of INChat?")} message={t("That removes the passcode. Sign in again to see your chats. Nothing is deleted.")} action={t("Sign out")} onClose={() => setAsking(false)} onConfirm={onForgot} />}
  </main>;
}
