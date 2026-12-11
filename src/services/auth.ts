// Signing in with Google, Microsoft or an email address, and plain words for anything that goes wrong.

export type Provider = "google" | "azure";
export const providers: { id: Provider; name: string }[] = [{ id: "google", name: "Google" }, { id: "azure", name: "Microsoft" }];
const nameOf = (id: Provider) => providers.find((provider) => provider.id === id)!.name;

const sentences: Record<string, string> = {
  invalid_credentials: "That email and password do not match.",
  email_not_confirmed: "Confirm your email first. The link is in your inbox.",
  user_already_exists: "This email already has an account. Sign in instead.",
  email_exists: "This email already has an account. Sign in instead.",
  over_request_rate_limit: "Too many tries. Wait a minute and try again.",
  over_email_send_rate_limit: "Too many emails were sent. Wait a few minutes and try again.",
  weak_password: "That password is too easy to guess. Choose a longer one.",
  same_password: "That is your old password. Choose a new one.",
  signup_disabled: "New accounts are closed for now.",
  email_address_invalid: "That email address does not look right.",
  validation_failed: "That email address does not look right.",
  otp_expired: "That link has expired. Ask for a new one.",
  reauthentication_needed: "Sign out, sign in again, then change the password.",
  session_not_found: "Your sign-in has ended. Sign in again.",
  user_banned: "This account has been closed.",
};

/** True when the account exists but its email address has not been confirmed yet. */
export const isUnconfirmed = (cause: unknown) => typeof cause === "object" && cause !== null && ((cause as { code?: string }).code === "email_not_confirmed" || /email not confirmed/i.test(String((cause as { message?: string }).message)));

/** What to tell the person about a failed sign-in. */
export function signInProblem(cause: unknown, otherwise = "That did not work. Try again.") {
  if (typeof cause !== "object" || cause === null) return otherwise;
  const { code = "", message = "", name = "" } = cause as { code?: string; message?: string; name?: string };
  if (name === "AuthRetryableFetchError" || /failed to fetch|network ?error|load failed/i.test(message)) return "No internet connection. Check it and try again.";
  if (sentences[code]) return sentences[code];
  if (/invalid login credentials/i.test(message)) return sentences.invalid_credentials;
  if (/email not confirmed/i.test(message)) return sentences.email_not_confirmed;
  if (/already registered/i.test(message)) return sentences.user_already_exists;
  if (/rate limit|too many/i.test(message)) return sentences.over_request_rate_limit;
  return message || otherwise;
}

/** The name an account came with: the one typed when it was made, or the one Google or Microsoft gave. */
export function nameFrom(person: { email?: string; user_metadata: Record<string, unknown> }) {
  const given = [person.user_metadata.name, person.user_metadata.full_name].find((name): name is string => typeof name === "string" && Boolean(name.trim()));
  return [...(given?.trim() || (person.email ?? "").split("@")[0])].slice(0, 60).join("").trim();
}

const authUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const authKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
let switchedOn: Promise<Partial<Record<Provider, boolean>> | null> | null = null;
/** Which of the two are switched on for this app. Null when that cannot be found out. */
function askSwitchedOn() {
  switchedOn ??= fetch(`${authUrl}/auth/v1/settings`, { headers: { apikey: authKey ?? "" } })
    .then(async (answer) => answer.ok ? ((await answer.json()) as { external?: Partial<Record<Provider, boolean>> }).external ?? null : null)
    .catch(() => null);
  return switchedOn;
}

/** Leaves for Google's or Microsoft's own page, which sends the person back signed in. */
export async function signInWith(provider: Provider, returnTo = window.location.origin, email = "") {
  const on = await askSwitchedOn();
  if (on && !on[provider]) {
    switchedOn = null;
    throw new Error(`${nameOf(provider)} sign-in is not ready yet. Use your email for now.`);
  }
  const { supabase } = await import("./supabase");
  const { error } = await supabase.auth.signInWithOAuth({ provider, options: {
    redirectTo: returnTo,
    scopes: provider === "azure" ? "openid profile email" : undefined,
    queryParams: email ? { login_hint: email } : { prompt: "select_account" },
  } });
  if (error) throw new Error(signInProblem(error));
}

/** What went wrong at Google, Microsoft or with an emailed link, told in the address bar; cleared once read. */
export function readLinkProblem() {
  const found = [window.location.hash.slice(1), window.location.search.slice(1)].map((part) => new URLSearchParams(part)).find((part) => part.get("error") || part.get("error_code"));
  if (!found) return "";
  window.history.replaceState(null, "", window.location.pathname);
  if (found.get("error_code") === "otp_expired") return sentences.otp_expired;
  if (found.get("error") === "access_denied") return "Sign-in was cancelled.";
  // Anyone can write a link, so its own words are never shown.
  const said = found.get("error_description") ?? "";
  if (/email/i.test(said) && /external provider|getting user/i.test(said)) return "That account did not share an email address. Use another one.";
  if (/multiple accounts/i.test(said)) return "Another account already uses this email. Sign in with your email and password.";
  if (/unverified|not (been )?(confirmed|verified)/i.test(said)) return "Confirm your email first. The link is in your inbox.";
  if (/signups? not allowed/i.test(said)) return sentences.signup_disabled;
  return "That sign-in did not finish. Try again.";
}

/** 0 (too short) to 4 (strong), and a word for it. */
export function passwordStrength(password: string): { score: number; word: string } {
  const missing = 12 - password.length;
  if (missing > 0) return { score: password.length >= 8 ? 1 : 0, word: `${missing} more letter${missing === 1 ? "" : "s"} or numbers` };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length;
  const different = new Set(password).size;
  if (different < 6 || /^(.+?)\1+$/.test(password) || /^(password|qwerty|12345|inchat)/i.test(password)) return { score: 1, word: "Easy to guess" };
  const score = Math.min(4, 2 + (kinds >= 3 ? 1 : 0) + (password.length >= 16 || (kinds >= 3 && password.length >= 14) ? 1 : 0));
  return { score, word: ["", "", "Good", "Strong", "Very strong"][score] };
}
