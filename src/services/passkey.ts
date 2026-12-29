// A fingerprint or face as the second step of signing in (server/passkeys.mjs). The browser asks the phone; what comes back
// is a signature. The fingerprint itself never reaches this page.
import { t } from "../i18n";

type Named = { type: "public-key"; id: string; transports?: string[] };
export type MakeOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials: Named[] };
export type AskOptions = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & { challenge: string; allowCredentials: Named[] };
export type Credential = { id: string; clientData: string; authenticatorData: string; publicKey?: string; signature?: string; transports?: string[] };

const text = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const bytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));
const named = (list: Named[]) => list.map((one) => ({ type: one.type, id: bytes(one.id), transports: one.transports as AuthenticatorTransport[] | undefined }));
class PasskeyError extends Error { code = "passkey"; }
const wrong = (cause: unknown) => new PasskeyError((cause as { name?: string } | null)?.name === "InvalidStateError" ? t("This device is there already.") : t("The fingerprint or face was not used. Try again, or type the code."));

/** Whether this device can check a finger or a face for a web page. */
export const canMakePasskey = async () => Boolean(window.PublicKeyCredential) && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);

export async function makePasskey(options: MakeOptions): Promise<Credential> {
  let made: PublicKeyCredential;
  try {
    made = await navigator.credentials.create({ publicKey: { ...options, challenge: bytes(options.challenge), user: { ...options.user, id: bytes(options.user.id) }, excludeCredentials: named(options.excludeCredentials) } }) as PublicKeyCredential;
  } catch (cause) { throw wrong(cause); }
  const answer = made?.response as AuthenticatorAttestationResponse | undefined;
  const key = answer?.getPublicKey?.();
  if (!answer || !key) throw new PasskeyError(t("This browser cannot keep a fingerprint for signing in. Use Chrome or Safari."));
  return { id: text(made.rawId), clientData: text(answer.clientDataJSON), authenticatorData: text(answer.getAuthenticatorData()), publicKey: text(key), transports: answer.getTransports?.() ?? [] };
}
export async function showPasskey(options: AskOptions): Promise<Credential> {
  let shown: PublicKeyCredential;
  try {
    shown = await navigator.credentials.get({ publicKey: { ...options, challenge: bytes(options.challenge), allowCredentials: named(options.allowCredentials) } }) as PublicKeyCredential;
  } catch (cause) { throw wrong(cause); }
  const answer = shown.response as AuthenticatorAssertionResponse;
  return { id: text(shown.rawId), clientData: text(answer.clientDataJSON), authenticatorData: text(answer.authenticatorData), signature: text(answer.signature) };
}

/** What this device is called in the list of kept fingerprints. */
export async function deviceName() {
  const agent = navigator.userAgent;
  const data = (navigator as Navigator & { userAgentData?: { getHighEntropyValues: (names: string[]) => Promise<{ model?: string }> } }).userAgentData;
  const model = await data?.getHighEntropyValues(["model"]).then((value) => value.model, () => "");
  return model || (/iphone/i.test(agent) ? "iPhone" : /ipad/i.test(agent) ? "iPad" : /android/i.test(agent) ? "Android" : /windows/i.test(agent) ? "Windows" : /mac os/i.test(agent) ? "Mac" : "Computer");
}
