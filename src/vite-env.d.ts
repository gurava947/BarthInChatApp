/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_CHAT_BACKEND?: "sqlite" | "supabase";
  /** Optional TURN relay for calls on strict networks, e.g. "turn:turn.example.com:3478" (comma-separated for several). */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
  /** "1" shows "Continue with Microsoft" on the sign-in page, "0" hides it. Unset keeps the default in services/auth.ts. */
  readonly VITE_SHOW_MICROSOFT_LOGIN?: string;
  /** "1" shows the Phone choice (texted code) on the sign-in page, "0" hides it. Unset keeps the default in services/auth.ts. */
  readonly VITE_SHOW_PHONE_LOGIN?: string;
}
