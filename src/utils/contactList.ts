// The contacts that the Android app puts behind "#contacts=" (android/, ContactsActivity): one number or email address a line.
export type Contacts = { emails: string[]; phones: string[] };

/** What stands behind "#contacts=": null when it is not a list, "refused" when the phone said no. */
export function readContacts(hash: string): Contacts | "refused" | null {
  const packed = /^#contacts=(.*)$/.exec(hash)?.[1];
  if (packed === undefined) return null;
  if (packed === "no") return "refused";
  try {
    const text = atob(packed.replace(/-/g, "+").replace(/_/g, "/"));
    const lines = new TextDecoder().decode(Uint8Array.from(text, (letter) => letter.charCodeAt(0))).split("\n").filter(Boolean);
    return { emails: lines.filter((line) => line.includes("@")), phones: lines.filter((line) => /^\d+$/.test(line)) };
  } catch {
    return null;
  }
}
