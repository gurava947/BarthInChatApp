// A passkey that holds the way back into the encrypted chats. The phone's password manager (Google, Apple) keeps it and
// brings it to the person's next phone; a fingerprint or face opens it. Its secret (WebAuthn PRF) stays on the device.
const input = new TextEncoder().encode("INChat encrypted chats 1");
type Prf = { prf?: { results?: { first?: BufferSource } } };
const toText = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));

export const canUsePasskeys = async () => typeof window !== "undefined" && Boolean(window.PublicKeyCredential)
  && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);

/** Asks for the fingerprint and gives what the passkey makes out of it, or null when this device cannot do that. */
export async function openPasskey(ids: string[]): Promise<{ id: string; secret: Uint8Array } | null> {
  const found = await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), userVerification: "required", timeout: 60_000,
    allowCredentials: ids.map((id) => ({ type: "public-key" as const, id: toBytes(id) as BufferSource })),
    extensions: { prf: { eval: { first: input } } } as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  const first = (found?.getClientExtensionResults() as Prf | undefined)?.prf?.results?.first;
  if (!found || !first) return null;
  const secret = new Uint8Array(ArrayBuffer.isView(first) ? first.buffer.slice(first.byteOffset, first.byteOffset + first.byteLength) : first.slice(0));
  return secret.length === 32 ? { id: toText(found.rawId), secret } : null;
}

/** Makes the account's passkey and opens it once, because some password managers make one that never opens again. */
export async function makePasskey(userId: string, name: string) {
  const account = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`INChat ${userId}`)));
  const made = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: "INChat" }, user: { id: account, name, displayName: name },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { residentKey: "required", userVerification: "required" }, timeout: 60_000, attestation: "none",
    extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  return made ? openPasskey([toText(made.rawId)]) : null;
}
