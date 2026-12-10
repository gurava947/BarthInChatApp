import { createClient } from "@supabase/supabase-js";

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

/** Checks a password without touching the session this page is signed in with. */
export async function checkPassword(email: string, password: string) {
  const check = createClient(supabaseUrl!, supabasePublishableKey!, { auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false, storageKey: "inchat-password-check" } });
  const { error } = await check.auth.signInWithPassword({ email, password });
  if (error) throw new Error("That password is not right.");
  await check.auth.signOut({ scope: "local" }).catch(() => undefined);
}
