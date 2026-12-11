import { useEffect, useState } from "react";
import { Choices, ToggleRow } from "./SettingsSections";
import { Icon } from "../Icon";
import { Demo } from "../Security/Demo";
import { PasscodePad, PasscodePage } from "../Security/Passcode";
import { addFinger, fingerReady, lockNow, removeFinger, removePasscode, setLockMinutes, setLockQuiet, setPasscode, tryPasscode, useLock } from "../../utils/lock";

/** Settings › Passcode lock, on this device only. */
export function PasscodeSettings({ name }: { name: string }) {
  const lock = useLock();
  const [step, setStep] = useState<"" | "old" | "new" | "again" | "off">("");
  const [length, setLength] = useState(4);
  const [first, setFirst] = useState("");
  const [note, setNote] = useState("");
  const [finger, setFinger] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { void fingerReady().then(setFinger); }, []);
  const close = () => { setStep(""); setFirst(""); setNote(""); };
  const full = async (code: string) => {
    if (step === "old" || step === "off") {
      if (!await tryPasscode(code, false)) { setNote("That is not it. Try again."); return false; }
      setNote("");
      if (step === "off") { removePasscode(); close(); } else { setLength(lock.length); setStep("new"); }
      return true;
    }
    if (step === "new") { setFirst(code); setNote(""); setStep("again"); return true; }
    if (code !== first) { setNote("They are not the same. Choose one again."); setFirst(""); window.setTimeout(() => setStep("new"), 560); return false; }
    await setPasscode(code);
    close();
    return true;
  };
  const useFinger = async () => {
    setError("");
    if (lock.finger) { removeFinger(); return; }
    await addFinger(name).catch(() => setError("Your device did not add it. Check that a screen lock with fingerprint or face is set up, then try again."));
  };
  return <>
    <div className={`secure-hero${lock.on ? " is-on" : ""}`}>
      <Demo kind="lock" />
      <strong>{lock.on ? "Passcode lock is on" : "Passcode lock is off"}</strong>
      <p>{lock.on ? "INChat on this device opens only with your passcode." : "Lock INChat on this device. Anyone you hand your phone to cannot open your chats."}</p>
      {lock.on
        ? <button type="button" className="soft-button" onClick={lockNow}><Icon name="lock" size={19} />Lock now</button>
        : <button type="button" className="primary-button" onClick={() => { setLength(4); setStep("new"); }}><Icon name="lock" size={19} />Turn on</button>}
    </div>
    {lock.on && <>
      <Choices label="Lock by itself" value={lock.minutes} options={[[0, "At once"], [1, "After 1 minute"], [5, "After 5 minutes"], [60, "After 1 hour"], [300, "After 5 hours"], [-1, "When INChat closes"]]} onChange={setLockMinutes} />
      {finger && <ToggleRow icon="fingerprint" title="Fingerprint or face" description="Open INChat the way you open this device" checked={lock.finger} onClick={() => void useFinger()} />}
      <ToggleRow icon="bell" title="Quiet notifications" description="While locked, they say only that a message came" checked={lock.quiet} onClick={() => setLockQuiet(!lock.quiet)} />
      <button type="button" className="tg-row" onClick={() => setStep("old")}><Icon name="dialpad" size={20} /><span>Change passcode</span></button>
      <button type="button" className="tg-row is-danger" onClick={() => setStep("off")}><Icon name="clear" size={20} /><span>Turn off passcode</span></button>
      <p className="settings-hint">Forgot it? The lock page lets you sign out and sign in again. The passcode stays on this device and is never sent anywhere.</p>
    </>}
    {error && <p className="feed-error" role="alert">{error}</p>}
    {step && <PasscodePage onClose={close}>
      <PasscodePad key={step + length} length={step === "old" || step === "off" ? lock.length : length} onFull={full}
        title={step === "old" ? "Your passcode now" : step === "off" ? "Enter your passcode" : step === "again" ? "The same again" : "Choose a passcode"}
        note={note || (step === "new" ? <button type="button" className="login-link" onClick={() => setLength(length === 4 ? 6 : 4)}>Use {length === 4 ? "six" : "four"} digits</button> : "")} />
    </PasscodePage>}
  </>;
}
