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
