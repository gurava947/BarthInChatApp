import { createClient } from "@supabase/supabase-js";
import { t } from "../i18n";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

// vite.config.ts also maps NEXT_PUBLIC_SUPABASE_* and SUPABASE_* (URL and ANON/PUBLISHABLE key) onto these names at build time.
if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error("Supabase is not configured for this build. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) in the host's environment variables, then build or redeploy again.");
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    autoRefreshToken: true,
    detectSessionInUrl: true,
    persistSession: true,
  },
});
// Lets code that must not fetch the library itself (switching accounts) reach the running one.
(globalThis as { inchatSupabase?: typeof supabase }).inchatSupabase = supabase;

/** Signs in a second time beside the session of this page, so that `use` can show the server who is asking. */
export async function proveIt(email: string, password: string, use: (proof: string) => Promise<void>) {
  const check = createClient(supabaseUrl!, supabasePublishableKey!, { auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false, storageKey: "inchat-password-check" } });
  const { data, error } = await check.auth.signInWithPassword({ email, password });
  if (error) throw /invalid|credential/i.test(error.message) ? new Error(t("That password is not right.")) : error;
  try { await use(data.session.access_token); } finally { await check.auth.signOut({ scope: "local" }).catch(() => undefined); }
}
