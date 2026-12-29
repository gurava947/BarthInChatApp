import { t } from "../i18n";
// Signing in with Google, Microsoft, an email address or a phone number, and plain words for anything that goes wrong.

export type Provider = "google" | "azure";
export const providers: { id: Provider; name: string }[] = [{ id: "google", name: "Google" }, { id: "azure", name: "Microsoft" }];
const nameOf = (id: Provider) => providers.find((provider) => provider.id === id)!.name;

// Two sign-in choices are hidden for now. Their code stays where it was. To show one again, change its `false` to `true`,
// or build with VITE_SHOW_MICROSOFT_LOGIN=1 or VITE_SHOW_PHONE_LOGIN=1 (a build that says 0 hides it again).
const flag = (asked: string | undefined, fallback: boolean) => asked === "1" ? true : asked === "0" ? false : fallback;
/** "Continue with Microsoft" on the sign-in and create-account pages. */
export const showMicrosoftLogin = flag(import.meta.env.VITE_SHOW_MICROSOFT_LOGIN, false);
/** The Phone choice beside Email on those pages, and the page for the code that was texted. */
export const showPhoneLogin = flag(import.meta.env.VITE_SHOW_PHONE_LOGIN, false);
/** The accounts the sign-in pages offer. `providers` still holds every one, to name the account a person already uses. */
export const loginProviders = providers.filter(({ id }) => id !== "azure" || showMicrosoftLogin);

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
  phone_provider_disabled: "Phone sign-in is not ready yet. Use your email, Google or Microsoft for now.",
  sms_send_failed: "The code could not be sent. Check the number and try again.",
  over_sms_send_rate_limit: "Too many codes were sent. Wait a few minutes and try again.",
  otp_disabled: "No account uses this number yet. Choose Create account.",
};

/** Accounts that sign in with a phone number are kept under an address that can never get mail (the server makes it).
    It is never shown: the number is. */
export const phoneDomain = "@phone.invalid";
export const isPhoneAccount = (email: string) => email.toLowerCase().endsWith(phoneDomain);

/** The countries people are likely to call from. The first is the one that is chosen to begin with. */
export const dialCodes: { code: string; name: string }[] = [
  { code: "91", name: "India" }, { code: "1", name: "USA, Canada" }, { code: "44", name: "United Kingdom" }, { code: "971", name: "UAE" },
  { code: "966", name: "Saudi Arabia" }, { code: "974", name: "Qatar" }, { code: "965", name: "Kuwait" }, { code: "968", name: "Oman" },
  { code: "973", name: "Bahrain" }, { code: "65", name: "Singapore" }, { code: "60", name: "Malaysia" }, { code: "61", name: "Australia" },
  { code: "64", name: "New Zealand" }, { code: "94", name: "Sri Lanka" }, { code: "977", name: "Nepal" }, { code: "880", name: "Bangladesh" },
  { code: "92", name: "Pakistan" }, { code: "49", name: "Germany" }, { code: "33", name: "France" }, { code: "81", name: "Japan" },
  { code: "82", name: "South Korea" }, { code: "86", name: "China" }, { code: "27", name: "South Africa" }, { code: "234", name: "Nigeria" },
  { code: "254", name: "Kenya" }, { code: "20", name: "Egypt" }, { code: "62", name: "Indonesia" }, { code: "63", name: "Philippines" },
];

/** The number in international form (+919876543210), or "" when what was typed cannot be a real number. A number
    typed with its own + keeps its own country code. */
export function internationalNumber(code: string, typed: string) {
  const text = typed.trim();
  const digits = text.replace(/\D/g, "");
  const full = text.startsWith("+") ? digits : `${code}${digits.replace(/^0+/, "")}`;
  if (full.length < 8 || full.length > 15) return "";
  // Indian mobile numbers are ten digits and begin with 6, 7, 8 or 9.
  if (full.startsWith("91") && !/^91[6-9]\d{9}$/.test(full)) return "";
  return `+${full}`;
}

/** +919876543210 as +91 98765 43210, to read. */
export function showPhone(number: string) {
  const digits = number.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length === 12) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  const code = dialCodes.map((item) => item.code).filter((candidate) => digits.startsWith(candidate)).sort((a, b) => b.length - a.length)[0] ?? "";
  return code ? `+${code} ${digits.slice(code.length)}` : `+${digits}`;
}

/** What to show as the address of an account: its email, or the number a phone account signs in with. */
export const addressOf = (email: string) => isPhoneAccount(email) ? showPhone(email.split("@")[0]) : email;

/** True when the account exists but its email address has not been confirmed yet. */
export const isUnconfirmed = (cause: unknown) => typeof cause === "object" && cause !== null && ((cause as { code?: string }).code === "email_not_confirmed" || /email not confirmed/i.test(String((cause as { message?: string }).message)));

/** What to tell the person about a failed sign-in. */
export function signInProblem(cause: unknown, otherwise = t("That did not work. Try again.")) {
  if (typeof cause !== "object" || cause === null) return otherwise;
  const { code = "", message = "", name = "" } = cause as { code?: string; message?: string; name?: string };
  if (sentences[code]) return t(sentences[code]);
  // Supabase answers a text it could not send with a 500, which the client library reports as a lost connection.
  if (/error sending .{0,30}(otp|sms)|unable to get sms provider/i.test(message)) return t(sentences.sms_send_failed);
  if (/database error (saving|granting|checking)|unexpected_failure|violates not-null|23502/i.test(message + " " + code)) return t("Your account could not be made right now. Try again in a few minutes.");
  if (name === "AuthRetryableFetchError" || /failed to fetch|network ?error|load failed/i.test(message)) return t("No internet connection. Check it and try again.");
  if (/invalid login credentials/i.test(message)) return t(sentences.invalid_credentials);
  if (/email not confirmed/i.test(message)) return t(sentences.email_not_confirmed);
  if (/already registered/i.test(message)) return t(sentences.user_already_exists);
  if (/unsupported phone provider|phone (provider|logins?|sign-?ins?|sign-?ups?)\b.{0,20}(not enabled|disabled)/i.test(message)) return t(sentences.phone_provider_disabled);
  if (/signups? not allowed for otp/i.test(message)) return t(sentences.otp_disabled);
  if (/rate limit|too many/i.test(message)) return t(sentences.over_request_rate_limit);
  return message || otherwise;
}

/** What to tell the person when the six-digit code they typed is refused. */
export function codeProblem(cause: unknown) {
  const { code = "", message = "" } = (typeof cause === "object" && cause !== null ? cause : {}) as { code?: string; message?: string };
  if (code === "otp_expired" || /token has expired or is invalid|invalid (token|otp)|expired/i.test(message)) return t("That code is not right, or it has expired. Check it, or ask for a new one.");
  return signInProblem(cause);
}

/** The name an account came with: the one typed when it was made, or the one Google or Microsoft gave. */
export function nameFrom(person: { email?: string; user_metadata: Record<string, unknown> }) {
  const given = [person.user_metadata.name, person.user_metadata.full_name].find((name): name is string => typeof name === "string" && Boolean(name.trim()));
  return [...(given?.trim() || (person.email ?? "").split("@")[0])].slice(0, 60).join("").trim();
}

const authUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const authKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
let switchedOn: Promise<Partial<Record<Provider | "phone", boolean>> | null> | null = null;
/** Which of Google, Microsoft and phone numbers are switched on for this app. Null when that cannot be found out. */
function askSwitchedOn() {
  switchedOn ??= fetch(`${authUrl}/auth/v1/settings`, { headers: { apikey: authKey ?? "" } })
    .then(async (answer) => answer.ok ? ((await answer.json()) as { external?: Partial<Record<Provider | "phone", boolean>> }).external ?? null : null)
    .catch(() => null);
  return switchedOn;
}

/** Texts a six-digit code to a number in international form. A new account is made only when `create` is true, so
    signing in with a number nobody has used does not make one. The name goes into the new account. */
export async function sendPhoneCode(phone: string, create: boolean, name: string) {
  const on = await askSwitchedOn();
  if (on && on.phone === false) {
    switchedOn = null;
    throw new Error(t(sentences.phone_provider_disabled));
  }
  const { supabase } = await import("./supabase");
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: create, data: create && name ? { name } : undefined } });
  if (error) throw new Error((error as { code?: string }).code === "validation_failed" ? t("That phone number does not look right.") : signInProblem(error));
}

/** Checks the six digits that came by text. The person is signed in when they are right. */
export async function verifyPhoneCode(phone: string, token: string) {
  const { supabase } = await import("./supabase");
  const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
  if (error) throw new Error(codeProblem(error));
  if (!data.session || !data.user) throw new Error(t("You could not be signed in. Try again."));
  return data.user;
}

/** Leaves for Google's or Microsoft's own page, which sends the person back signed in. */
export async function signInWith(provider: Provider, returnTo = window.location.origin, email = "") {
  const on = await askSwitchedOn();
  if (on && !on[provider]) {
    switchedOn = null;
    throw new Error(t("{provider} sign-in is not ready yet. Use your email for now.", { provider: nameOf(provider) }));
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
  if (missing > 0) return { score: password.length >= 8 ? 1 : 0, word: t(missing === 1 ? "1 more letter or numbers" : "{missing} more letters or numbers", { missing }) };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length;
  const different = new Set(password).size;
  if (different < 6 || /^(.+?)\1+$/.test(password) || /^(password|qwerty|12345|inchat)/i.test(password)) return { score: 1, word: t("Easy to guess") };
  const score = Math.min(4, 2 + (kinds >= 3 ? 1 : 0) + (password.length >= 16 || (kinds >= 3 && password.length >= 14) ? 1 : 0));
  return { score, word: t(["", "", "Good", "Strong", "Very strong"][score]) };
}
