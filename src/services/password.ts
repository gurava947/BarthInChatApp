// Choosing a new password. Everyone else who is signed in to the account has to sign in again.
import { api, ApiError } from "./api";
import { t } from "../i18n";
import { signInProblem } from "./auth";

/** Saves the new password. `now` is the old one, where it has to be shown first. False when the other devices could not be signed out. */
export async function saveNewPassword(password: string, now?: { email: string; password: string }) {
  if (password.length < 12) throw new Error(t("Use a password with at least 12 characters."));
  const { supabase, proveIt } = await import("./supabase");
  if (now) await proveIt(now.email, now.password, async () => undefined).catch((cause) => { throw new Error(signInProblem(cause)); });
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(signInProblem(error));
  const steps = await Promise.allSettled([
    // An account that has never opened INChat has no devices yet.
    api.endOtherSignIns().catch((cause) => { if (!(cause instanceof ApiError && cause.status === 401)) throw cause; }),
    supabase.auth.signOut({ scope: "others" }).then(({ error: failed }) => { if (failed) throw failed; }),
  ]);
  return steps.every((step) => step.status === "fulfilled");
}
