import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";

import { supabase, supabaseConfigurationError } from "../lib/supabase";

type AuthContextValue = {
  session: Session | null;
  mfaPending: boolean;
  authChecking: boolean;
  ready: boolean;
  configurationError: string | null;
  initializationError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (displayName: string, email: string, password: string) => Promise<boolean>;
  resetPassword: (email: string) => Promise<void>;
  verifyMfa: (code: string) => Promise<void>;
  cancelMfa: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function getRequiredMfaFactorId() {
  if (!supabase) return null;
  const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) throw assuranceError;
  if (assurance.nextLevel !== "aal2" || assurance.currentLevel === "aal2") return null;

  const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
  if (factorsError) throw factorsError;
  const verifiedFactor = factors.totp.find((factor) => factor.status === "verified");
  if (!verifiedFactor) throw new Error("Two-step verification is required, but no verified authenticator is available.");
  return verifiedFactor.id;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [authCheckPending, setAuthCheckPending] = useState(true);
  const [ready, setReady] = useState(false);
  const [initializationError, setInitializationError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setAuthCheckPending(false);
      setReady(true);
      return;
    }

    const client = supabase;
    let active = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession);
        if (!nextSession) setMfaFactorId(null);
      }
    });

    void client.auth.getSession().then(async ({ data, error }) => {
      if (error) throw error;
      if (data.session) {
        try {
          const factorId = await getRequiredMfaFactorId();
          if (active) setMfaFactorId(factorId);
        } catch (mfaError) {
          const { error: signOutError } = await client.auth.signOut();
          if (signOutError) throw new Error(`Could not verify the restored session or sign it out: ${signOutError.message}`);
          throw mfaError;
        }
      }
      if (active) setSession(data.session);
    }).catch((error: unknown) => {
      if (active) {
        setInitializationError(error instanceof Error ? error.message : "Could not restore the sign-in session.");
      }
    }).finally(() => {
      if (active) {
        setAuthCheckPending(false);
        setReady(true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    session,
    mfaPending: Boolean(mfaFactorId),
    authChecking: authCheckPending,
    ready,
    configurationError: supabaseConfigurationError,
    initializationError,
    async signIn(email, password) {
      if (!supabase) throw new Error(supabaseConfigurationError ?? "Supabase is unavailable.");
      setAuthCheckPending(true);
      let signedIn = false;
      try {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        signedIn = true;
        setMfaFactorId(await getRequiredMfaFactorId());
      } catch (authError) {
        if (signedIn) {
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError) {
            throw new Error(`Could not verify your security level or sign out: ${signOutError.message}`);
          }
        }
        throw authError;
      } finally {
        setAuthCheckPending(false);
      }
    },
    async signUp(displayName, email, password) {
      if (!supabase) throw new Error(supabaseConfigurationError ?? "Supabase is unavailable.");
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName } },
      });
      if (error) throw error;
      return !data.session;
    },
    async resetPassword(email) {
      if (!supabase) throw new Error(supabaseConfigurationError ?? "Supabase is unavailable.");
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) throw error;
    },
    async verifyMfa(code) {
      if (!supabase || !mfaFactorId) throw new Error("No authenticator verification is pending.");
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code });
      if (error) throw error;
      setMfaFactorId(null);
    },
    async cancelMfa() {
      if (!supabase) throw new Error(supabaseConfigurationError ?? "Supabase is unavailable.");
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setMfaFactorId(null);
    },
    async signOut() {
      if (!supabase) throw new Error(supabaseConfigurationError ?? "Supabase is unavailable.");
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setMfaFactorId(null);
    },
  }), [authCheckPending, initializationError, mfaFactorId, ready, session]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider.");
  return context;
}
