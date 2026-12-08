/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_CHAT_BACKEND?: "sqlite" | "supabase";
  /** Optional TURN relay for calls on strict networks, e.g. "turn:turn.example.com:3478" (comma-separated for several). */
  readonly VITE_TURN_URL?: string;
  readonly VITE_TURN_USERNAME?: string;
  readonly VITE_TURN_CREDENTIAL?: string;
}
