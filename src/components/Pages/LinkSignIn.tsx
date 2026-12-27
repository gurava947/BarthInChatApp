import { useEffect, useRef, useState } from "react";
import { GradientQr } from "./SettingsSections";
import { api } from "../../services/api";

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** On a computer: a picture to scan with a phone that is already signed in. */
export function LinkSignIn({ onSignedIn }: { onSignedIn: (key: string) => Promise<void> }) {
  const [link, setLink] = useState<{ id: string; number: number } | null>(null);
  const [problem, setProblem] = useState("");
  const [round, setRound] = useState(0);
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;
  useEffect(() => {
    let active = true;
    let timer = 0;
    setLink(null);
    setProblem("");
    void (async () => {
      // The picture alone is worth nothing: the key is handed only to the page that knows this secret.
      const secret = hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
      const proof = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
      const made = await api.startLink(proof);
      if (!active) return;
      setLink(made);
      const ask = async () => {
        if (!active) return;
        const answer = await api.claimLink(made.id, secret).catch((cause: unknown) => ({ gone: cause instanceof Error && "status" in cause && cause.status === 410 }));
        if (!active) return;
        if ("token" in answer && answer.token) { await signedIn.current(answer.token); return; }
        if ("gone" in answer && answer.gone) {
          if (round < 4) setRound((count) => count + 1); else setProblem("This code is no longer fresh.");
          return;
        }
        timer = window.setTimeout(() => void ask(), document.hidden ? 4000 : 1500);
      };
      timer = window.setTimeout(() => void ask(), 1500);
    })().catch((cause: unknown) => { if (active) setProblem(cause instanceof Error ? cause.message : "The code could not be made."); });
    return () => { active = false; window.clearTimeout(timer); };
  }, [round]);
  return <div className="link-sign-in">
    <div className={`link-code${problem ? " is-old" : ""}`}>
      {link ? <GradientQr value={`${window.location.origin}/?link=${link.id}`} label="Code to scan with your phone" name="IN" /> : <span className="gradient-qr"><i className="spin" /></span>}
      {problem && <button type="button" className="login-submit" onClick={() => setRound((count) => count + 1)}>Show a new code</button>}
    </div>
    <ol>
      <li>Open INChat on your phone.</li>
      <li>Go to <b>Settings › Devices</b> and tap <b>Link a device</b>.</li>
      <li>Scan this code, then tap <strong>{link?.number ?? "··"}</strong></li>
    </ol>
    {problem && <div className="login-error" role="alert">{problem}</div>}
  </div>;
}
