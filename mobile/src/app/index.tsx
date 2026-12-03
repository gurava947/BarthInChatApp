import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../providers/AuthProvider";

export default function IndexScreen() {
  const { session, mfaPending, authChecking, ready, configurationError, initializationError, signIn, signUp, resetPassword, verifyMfa, cancelMfa, signOut } = useAuth();
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "reset">("sign-in");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  const submit = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (mfaPending) {
        await verifyMfa(mfaCode);
        setMfaCode("");
        return;
      }
      if (mode === "reset") {
        await resetPassword(email.trim());
        setNotice("If an account exists for this email, a password reset link will be sent.");
        return;
      }
      if (mode === "sign-up") {
        if (!displayName.trim()) throw new Error("Enter a display name.");
        if (password.length < 12) throw new Error("Use at least 12 characters for your password.");
        const needsVerification = await signUp(displayName.trim(), email.trim(), password);
        if (needsVerification) {
          setNotice("Check your email to verify your account, then return here to sign in.");
        } else {
          setNotice("Your account is ready.");
        }
      } else {
        await signIn(email.trim(), password);
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return <SafeAreaView style={styles.centered}><ActivityIndicator color="#6958d6" /></SafeAreaView>;
  }

  if (session && !mfaPending && !authChecking) {
    return <SafeAreaView style={styles.centered}>
      <View style={styles.card}>
        <Text style={styles.brand}>INChat</Text>
        <Text style={styles.title}>Signed in</Text>
        <Text style={styles.description}>{session.user.email}</Text>
        <Text style={styles.description}>Your account is connected. Loading the inbox will be available once the API is configured.</Text>
        {signOutError ? <Text style={styles.error} accessibilityRole="alert">{signOutError}</Text> : null}
        <Pressable
          accessibilityRole="button"
          disabled={signOutBusy}
          onPress={() => {
            setSignOutBusy(true);
            setSignOutError("");
            void signOut().catch((signOutFailure: unknown) => {
              setSignOutError(signOutFailure instanceof Error ? signOutFailure.message : "Could not sign out.");
            }).finally(() => setSignOutBusy(false));
          }}
          style={({ pressed }) => [styles.primaryButton, (pressed || signOutBusy) && styles.buttonMuted]}
        >
          {signOutBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Sign out</Text>}
        </Pressable>
      </View>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.logo}><Text style={styles.logoText}>IN</Text></View>
            <Text style={styles.eyebrow}>{mfaPending ? "TWO-STEP VERIFICATION" : "PRIVATE MESSAGING"}</Text>
            <Text style={styles.title}>{mfaPending ? "Verify your identity" : mode === "reset" ? "Reset your password" : mode === "sign-in" ? "Welcome to INChat" : "Create your account"}</Text>
            <Text style={styles.description}>
              {mfaPending ? "Enter the current six-digit code from your authenticator app." : mode === "reset" ? "We’ll send a password reset link to your email address." : "Sign in to connect with people and continue your conversations."}
            </Text>

            {!mfaPending && configurationError && <Text style={styles.error} accessibilityRole="alert">{configurationError}</Text>}
            {!mfaPending && initializationError && <Text style={styles.error} accessibilityRole="alert">{initializationError}</Text>}

            {!mfaPending && mode === "sign-up" && (
              <View style={styles.field}>
                <Text style={styles.label}>Display name</Text>
                <TextInput
                  accessibilityLabel="Display name"
                  autoCapitalize="words"
                  maxLength={60}
                  onChangeText={setDisplayName}
                  placeholder="Your name"
                  placeholderTextColor="#8b8da0"
                  style={styles.input}
                  value={displayName}
                />
              </View>
            )}

            {!mfaPending && <View style={styles.field}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                accessibilityLabel="Email"
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="name@example.com"
                placeholderTextColor="#8b8da0"
                style={styles.input}
                value={email}
              />
            </View>}

            {mfaPending ? (
              <View style={styles.field}>
                <Text style={styles.label}>Authenticator code</Text>
                <TextInput
                  accessibilityLabel="Authenticator code"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  maxLength={6}
                  onChangeText={(value) => setMfaCode(value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6-digit code"
                  placeholderTextColor="#8b8da0"
                  style={styles.input}
                  value={mfaCode}
                />
              </View>
            ) : mode !== "reset" && (
              <View style={styles.field}>
                <Text style={styles.label}>Password</Text>
                <TextInput
                  accessibilityLabel="Password"
                  autoCapitalize="none"
                  autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                  onChangeText={setPassword}
                  placeholder={mode === "sign-up" ? "At least 12 characters" : "Your password"}
                  placeholderTextColor="#8b8da0"
                  secureTextEntry
                  style={styles.input}
                  value={password}
                />
              </View>
            )}

            {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            {notice ? <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={busy || Boolean(configurationError) || (mfaPending && mfaCode.length !== 6)}
              onPress={() => void submit()}
              style={({ pressed }) => [styles.primaryButton, (pressed || busy || configurationError || (mfaPending && mfaCode.length !== 6)) && styles.buttonMuted]}
            >
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>{mfaPending ? "Verify and sign in" : mode === "reset" ? "Send reset link" : mode === "sign-in" ? "Sign in" : "Create account"}</Text>}
            </Pressable>

            {!mfaPending && mode === "sign-in" && <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  setMode("reset");
                  setError("");
                  setNotice("");
                }}
                style={styles.switchButton}
              >
                <Text style={styles.switchText}>Forgot password?</Text>
              </Pressable>}

            {!mfaPending && <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => {
                setMode((current) => current === "sign-in" ? "sign-up" : "sign-in");
                setError("");
                setNotice("");
              }}
              style={styles.switchButton}
            >
              <Text style={styles.switchText}>
                {mode === "sign-up" ? "I already have an account" : mode === "reset" ? "Back to sign in" : "Create a new account"}
              </Text>
            </Pressable>}
            {mfaPending && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  setBusy(true);
                  void cancelMfa().catch((cancelError: unknown) => {
                    setError(cancelError instanceof Error ? cancelError.message : "Could not cancel verification.");
                  }).finally(() => setBusy(false));
                }}
                style={styles.switchButton}
              >
                <Text style={styles.switchText}>Cancel sign in</Text>
              </Pressable>
            )}
            <Text style={styles.footnote}>
              {mfaPending ? "Codes refresh frequently; wait for the next code if this one expires." : mode === "reset" ? "Follow the email link, then return here to sign in." : "Use at least 12 characters for new passwords. Email verification may be required."}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: "#f6f7fb" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: "#f6f7fb" },
  scrollContent: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 430, borderRadius: 28, padding: 28, backgroundColor: "#fff", shadowColor: "#17203b", shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 4 },
  logo: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#6958d6", marginBottom: 24 },
  logoText: { color: "#fff", fontSize: 20, fontWeight: "800" },
  brand: { color: "#6958d6", fontSize: 15, fontWeight: "800", letterSpacing: 1 },
  eyebrow: { color: "#6958d6", fontSize: 11, fontWeight: "800", letterSpacing: 1.5 },
  title: { color: "#17203b", fontSize: 28, fontWeight: "800", marginTop: 8 },
  description: { color: "#6d7186", fontSize: 14, lineHeight: 21, marginTop: 8 },
  field: { marginTop: 20 },
  label: { color: "#252b41", fontSize: 13, fontWeight: "700", marginBottom: 8 },
  input: { borderWidth: 1, borderColor: "#e1e3ed", borderRadius: 14, color: "#17203b", paddingHorizontal: 15, paddingVertical: 13, fontSize: 15, backgroundColor: "#fbfbfd" },
  primaryButton: { minHeight: 52, borderRadius: 15, marginTop: 24, alignItems: "center", justifyContent: "center", backgroundColor: "#6958d6" },
  primaryButtonText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  buttonMuted: { opacity: 0.62 },
  switchButton: { alignItems: "center", paddingVertical: 16 },
  switchText: { color: "#6958d6", fontSize: 14, fontWeight: "700" },
  footnote: { color: "#86899b", fontSize: 12, lineHeight: 18, textAlign: "center" },
  error: { color: "#b42335", backgroundColor: "#fff0f2", borderRadius: 12, padding: 12, marginTop: 16, fontSize: 13, lineHeight: 19 },
  notice: { color: "#176b4d", backgroundColor: "#eaf8f1", borderRadius: 12, padding: 12, marginTop: 16, fontSize: 13, lineHeight: 19 },
});
