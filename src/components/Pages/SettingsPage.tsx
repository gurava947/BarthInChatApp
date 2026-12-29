import { t } from "../../i18n";
import { useEffect, useState, useLayoutEffect, useRef } from "react";
import type { FormEvent } from "react";
import { Avatar } from "../Avatar/Avatar";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { PasswordField } from "../Form/Field";
import { Icon } from "../Icon";
import { Sheet } from "../Chats/Dialogs";
import { useSocial } from "../Social/context";
import { useLayer } from "../../utils/layers";
import { Logo } from "../Brand/Logo";
import type { Chat, PrivacySettings, StorageInfo, StorageUsage, User } from "../../types";
import { CollectionsSettings, DeleteSettings, HiddenWordsSettings, PeopleListsSettings, StoryArchiveSettings } from "./ExtraSettings";
import { FolderSettings } from "./ChatFolders";
import { DeviceCache, LoadSettings, PowerSettings, UsageChart } from "./DataSettings";
import { StorageUsageScreen } from "./StorageUsage";
import { DataUsageScreen } from "./DataUsage";
import { AutoDownloadScreen } from "./AutoDownload";
import { MyQrCode } from "./QrCard";
import { BlockedUsers, ChatSettings, SettingRow, ToggleRow } from "./SettingsSections";
import { PermissionsPage } from "./PermissionsPage";
import { PrivacySection } from "./Privacy";
import { EncryptionSettings } from "../Chats/SealedSheets";
import { PasscodeSettings } from "./PasscodeSettings";
import { DeviceSettings } from "./Devices";
import { ProfileLookCard } from "./ProfileLook";
import { ChannelCard } from "./PersonalChannel";
import { AutomationCard } from "./ChatAutomation";
import { HelpSettings, LanguageSettings } from "./HelpPage";
import { addAccount, maxAccounts, switchAccount, useAccounts } from "../../services/accounts";
import { CallSettings, DraftsSettings, StickerSettings } from "./MoreSettings";
import { ApiError, api, isSupabaseChatMode, linkedKey } from "../../services/api";
import { setPrefs, setupTips, usePrefs, type Prefs } from "../../utils/prefs";
import { cleanUsername } from "../../utils/username";
import { saveNewPassword } from "../../services/password";
import { addressOf, isPhoneAccount, loginProviders, providers } from "../../services/auth";
import { onAndroid, onHomeScreen, openPhoneSetup, pushState, type PushState } from "../../utils/push";
import { MuteAll } from "../Layout/MessageAlerts";
import { TwoFactorSettings } from "./TwoFactor";
import type { IconName } from "../../types";
import { initials } from "../../utils/initials";

type TotpSetup = { factorId: string; qrCode: string; secret: string };
const loadSupabase = async () => (await import("../../services/supabase")).supabase;

/** The authenticator of earlier versions, for accounts that still use it. */
function OlderTwoFactor() {
  const [factorId, setFactorId] = useState("");
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    void loadSupabase().then((supabase) => supabase.auth.mfa.listFactors()).then(({ data, error: factorError }) => {
      if (!active) return;
      if (factorError) {
        setError(factorError.message);
        return;
      }
      const verified = data.totp.find((factor) => factor.status === "verified");
      setFactorId(verified?.id ?? "");
      setEnabled(Boolean(verified));
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : t("Could not load authenticator settings."));
    });
    return () => { active = false; };
  }, []);

  const beginSetup = async () => {
    setBusy(true);
    setError("");
    try {
      const supabase = await loadSupabase();
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "INChat authenticator",
      });
      if (enrollError) throw enrollError;
      setSetup({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Could not start authenticator setup."));
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (factor: string, otp: string) => {
    const supabase = await loadSupabase();
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: factor });
    if (challengeError) throw challengeError;
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: factor,
      challengeId: challenge.id,
      code: otp,
    });
    if (verifyError) throw verifyError;
  };

  const confirmSetup = async () => {
    if (!setup || !/^\d{6}$/.test(code)) {
      setError(t("Enter the six-digit code from your authenticator app."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await verifyCode(setup.factorId, code);
      setFactorId(setup.factorId);
      setEnabled(true);
      setSetup(null);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("The authenticator code could not be verified."));
    } finally {
      setBusy(false);
    }
  };

  const cancelSetup = async () => {
    if (!setup) return;
    setBusy(true);
    setError("");
    try {
      const supabase = await loadSupabase();
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: setup.factorId });
      if (unenrollError) throw unenrollError;
      setSetup(null);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Could not cancel authenticator setup."));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!factorId || !/^\d{6}$/.test(code)) {
      setError(t("Enter a current six-digit authenticator code to turn off two-step verification."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await verifyCode(factorId, code);
      const supabase = await loadSupabase();
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
      if (unenrollError) throw unenrollError;
      setFactorId("");
      setEnabled(false);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Could not disable two-step verification."));
    } finally {
      setBusy(false);
    }
  };

  return <div className="two-factor-settings">
    <div className="setting-row">
      <span className="setting-icon"><Icon name="lock" size={19} /></span>
      <span className="setting-copy"><strong>{t("Two-step verification")}</strong><small>{enabled ? t("Authenticator app is connected to this account.") : t("Add a time-based authenticator code to sign in.")}</small></span>
      <span className={`security-status-badge${enabled ? " is-enabled" : ""}`}>{enabled ? t("ON") : t("OFF")}</span>
    </div>
    {setup && <div className="totp-setup">
      <p>{t("Scan this QR code with an authenticator app, or enter the setup key manually.")}</p>
      <img className="totp-qr" src={setup.qrCode} alt={t("Authenticator setup QR code")} />
      <code className="totp-secret">{setup.secret}</code>
      <label>{t("Six-digit code")}<input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
      <div className="security-actions">
        <button className="primary-button" type="button" disabled={busy} onClick={() => void confirmSetup()}>{busy ? t("Verifying…") : t("Verify and enable")}</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void cancelSetup()}>{t("Cancel setup")}</button>
      </div>
    </div>}
    {enabled && !setup && <>
      <label className="totp-code-label">{t("Authenticator code to disable")}<input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
      <button className="text-button" type="button" disabled={busy} onClick={() => void disable()}>{busy ? t("Checking…") : t("Turn off two-step verification")}</button>
    </>}
    {!enabled && !setup && <button className="primary-button" type="button" disabled={busy} onClick={() => void beginSetup()}>{busy ? t("Preparing…") : t("Set up authenticator")}</button>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </div>;
}

/** What stands between this device and notifications, if anything. */
function PushHint({ userId, on }: { userId: string; on: boolean }) {
  const [state, setState] = useState<PushState | "">("");
  const [sent, setSent] = useState("");
  useEffect(() => {
    // The first time, a browser can need half a minute to set this up.
    let timer = 0;
    let tries = 0;
    let stopped = false;
    const look = () => void pushState().then((found) => {
      if (stopped) return;
      setState(found);
      if (on && found === "off" && ++tries < 60) timer = window.setTimeout(look, 1500);
    });
    look();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [on]);
  if (state === "install") return <p className="settings-hint is-strong">{t("On iPhone and iPad: tap Share, choose “Add to Home Screen”, open INChat from there, then turn this on.")}</p>;
  if (state === "denied") return <p className="settings-hint is-strong">{t("Notifications are blocked for INChat. Allow them in your browser’s site settings, then turn this on.")}</p>;
  if (state === "unsupported") return <p className="settings-hint">{t("This browser shows notifications only while INChat is open.")}</p>;
  if (on && state === "off") return <p className="settings-hint" role="status">{t("Setting up this device…")}</p>;
  if (state !== "on" || !on) return null;
  return <p className="settings-hint">{t("This device gets notifications.")} <button type="button" className="hint-link" onClick={() => void api.testPush(userId).then(() => setSent(t("Sent. It arrives in a few seconds.")), (cause: unknown) => setSent(cause instanceof Error ? cause.message : t("Could not send it.")))}>{t("Send a test")}</button> {sent}</p>;
}

/** Accounts on this device: the one in use, the ones waiting, and Add account. */
function AccountsGroup({ user, avatarUrl }: { user: User; avatarUrl: string }) {
  const list = useAccounts();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const waiting = list.filter((item) => item.id !== user.id && item.keep);
  const go = (id: string, action: () => Promise<void>) => { setBusy(id); setProblem(""); void action().catch((cause: unknown) => { setBusy(""); setProblem(errorText(cause, t("That did not work."))); }); };
  return <div className="settings-group surface-card accounts-group" aria-label={t("Accounts")}>
    <div className="setting-row account-row is-current"><Avatar id={user.id} initials={initials(user.name)} imageUrl={avatarUrl} /><span className="setting-copy"><strong>{user.name}</strong><small>{t("In use")}</small></span><Icon name="check" size={18} /></div>
    {waiting.map((item) => <button type="button" className="setting-row setting-row-action account-row" key={item.id} disabled={Boolean(busy)} aria-busy={busy === item.id} onClick={() => go(item.id, () => switchAccount(user.id, item.id))}>
      <Avatar id={item.id} initials={initials(item.name)} imageUrl={item.avatarUrl} /><span className="setting-copy"><strong>{item.name}</strong><small>{busy === item.id ? t("Switching…") : `@${item.username || t("account")} · ${t("Switch")}`}</small></span><Icon name="accounts" size={18} />
    </button>)}
    {list.length < maxAccounts && <button type="button" className="setting-row setting-row-action account-row" disabled={Boolean(busy)} onClick={() => go("add", () => addAccount(user.id))}><span className="setting-icon is-tinted" style={{ background: "#2f8fe0" }}><Icon name="plus" size={18} /></span><span className="setting-copy"><strong>{t("Add account")}</strong><small>{t("Up to {count} on this device; switch with one tap", { count: maxAccounts })}</small></span></button>}
    {problem && <p className="feed-error" role="alert">{problem}</p>}
  </div>;
}

export type Section = "account" | "appearance" | "privacy" | "deleting" | "lists" | "hiddenWords" | "archive" | "collections" | "notifications" | "permissions" | "data" | "folders" | "devices" | "twoStep" | "passcode" | "blocked" | "power" | "storage" | "dataUsage" | "autoDownload" | "calls" | "drafts" | "stickers" | "language" | "help";
const sections: { id: Section; icon: IconName; title: string; description: string; color: string; words: string; local?: boolean; parent?: Section }[] = [
  { id: "account", icon: "user", title: "My account", description: "Name, username, bio, password", color: "#2f8fe0", words: "delete sign out" },
  { id: "appearance", icon: "chat", title: "Chat settings", description: "Theme, wallpaper, text size, gestures", color: "#e8913a", words: "night day colour color corners icon swipe animations microphone enter distance list media" },
  { id: "privacy", icon: "lock", title: "Privacy and security", description: "Last seen, blocked users, two-step verification", color: "#8e8e93", words: "read receipts typing presence block" },
  { id: "deleting", icon: "delete", title: "Deleting messages", description: "Confirmation, default action, undo time", color: "#d14343", words: "delete undo remove everyone confirm" },
  { id: "lists", icon: "user", title: "Close friends and lists", description: "Close friends, hide story, restricted, favorites", color: "#1fa855", words: "close friends restrict favorite story hide" },
  { id: "hiddenWords", icon: "eye", title: "Hidden words", description: "Fold away messages and comments with these words", color: "#6e6e73", words: "filter offensive mute words comments" },
  { id: "archive", icon: "calendar", title: "Stories archive", description: "Every story you shared", color: "#c2410c", words: "story stories archive history" },
  { id: "collections", icon: "bookmark", title: "Saved collections", description: "Group your saved posts", color: "#0e7490", words: "saved bookmark collection" },
  { id: "notifications", icon: "bell", title: "Notifications", description: "Sounds, calls, badges", color: "#e5484d", words: "preview alerts ringtone" },
  { id: "permissions", icon: "shield", title: "Permissions", description: "Notifications, auto start, contacts, location, storage", color: "#0e7490", words: "allow access background battery anumathi అనుమతులు", local: true },
  { id: "calls", icon: "call", title: "Calls", description: "Less data, which devices ring", color: "#1f9d55", words: "data saver mobile bitrate quality ring device" },
  { id: "stickers", icon: "sticker", title: "Stickers and emoji", description: "Large emoji, moving stickers, recent", color: "#e8913a", words: "emoji sticker reaction big" },
  { id: "drafts", icon: "draft", title: "Drafts", description: "Unsent text in your chats", color: "#6e6e73", words: "draft unsent typed delete" },
  { id: "language", icon: "language", title: "Language", description: "English or Telugu", color: "#7a5af8", words: "telugu english bhasha భాష voice text speech transcript" },
  { id: "help", icon: "help", title: "Help", description: "Questions and answers, report a problem", color: "#3aa0d8", words: "faq question support problem sahayam సహాయం" },
  { id: "data", icon: "storage", title: "Data and storage", description: "Storage used, media loading, reels", color: "#17935f", words: "autoplay loop clear history power saving battery" },
  { id: "folders", icon: "folder", title: "Chat folders", description: "Group chats into tabs", color: "#3aa0d8", words: "tabs", local: true },
  { id: "devices", icon: "devices", title: "Devices", description: "Signed-in browsers", color: "#7a5af8", words: "sessions qr link sign in phone computer", local: true },
  { id: "twoStep", icon: "shield", title: "Two-step sign-in", description: "A code from your phone after your password", color: "#1f9d55", words: "verification authenticator backup codes security", local: true, parent: "privacy" },
  { id: "passcode", icon: "fingerprint", title: "Passcode lock", description: "Lock INChat on this device", color: "#1f9d55", words: "pin fingerprint face security", parent: "privacy" },
  { id: "blocked", icon: "block", title: "Blocked people", description: "They cannot write to you or call you", color: "#d14343", words: "block unblock", local: true, parent: "privacy" },
  { id: "power", icon: "power", title: "Power saving options", description: "What may move, low battery", color: "#d9822b", words: "animation battery effects glass blur frames smooth", parent: "data" },
  { id: "storage", icon: "storage", title: "Storage usage", description: "What this device keeps, by kind and by chat", color: "#17935f", words: "cache clear files photos videos voice stickers remove old auto-remove space", parent: "data" },
  { id: "dataUsage", icon: "chart", title: "Data usage", description: "Sent and received, by network", color: "#17935f", words: "mobile wifi roaming statistics megabytes reset network", parent: "data" },
  { id: "autoDownload", icon: "download", title: "Auto-download media", description: "What loads by itself on mobile data, Wi-Fi and roaming", color: "#17935f", words: "photos videos files size limit save gallery download mobile wifi roaming", parent: "data" },
];

const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

function AccountSection({ user, avatarUrl, onRenamed, onSaved }: { user: User; avatarUrl: string; onRenamed: (user: User) => void; onSaved: () => void }) {
  const [name, setName] = useState(user.name);
  const [password, setPassword] = useState("");
  const [current, setCurrent] = useState("");
  const [hasPassword, setHasPassword] = useState(true);
  /** The accounts (Google, Microsoft) this person came in with; empty until known. */
  const [cameWith, setCameWith] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setStatus("");
    try {
      setStatus(await action());
    } catch (cause) {
      setStatus(errorText(cause, t("That change could not be saved.")));
    } finally {
      setBusy(false);
    }
  };
  const saveName = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.saveProfile(user.id, { name: name.trim() });
      onRenamed({ ...user, name: name.trim() });
      return t("Name saved.");
    });
  };
  const [details, setDetails] = useState({ username: user.username || cleanUsername(user.name), bio: user.bio ?? "" });
  const saveDetails = (event: FormEvent) => {
    event.preventDefault();
    const username = cleanUsername(details.username) || cleanUsername(user.name);
    setDetails({ ...details, username });
    void run(async () => {
      await api.saveProfile(user.id, { username, bio: details.bio.trim(), pronouns: user.pronouns ?? "" });
      return t("Profile saved. Everyone sees it now.");
    });
  };
  const savePassword = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const everywhere = await saveNewPassword(password, hasPassword ? { email: user.email, password: current } : undefined);
      setPassword("");
      setCurrent("");
      return everywhere ? t("Password changed. Your other devices were signed out.") : t("Password changed. Some devices may still be signed in: check Settings › Devices.");
    });
  };
  // Someone who came with Google or Microsoft has no password yet.
  useEffect(() => {
    if (linkedKey()) return;
    void loadSupabase().then((supabase) => supabase.auth.getUser()).then(({ data }) => {
      const ways = data.user?.identities?.map((way) => way.provider) ?? [];
      setHasPassword(!ways.length || ways.includes("email"));
      setCameWith(providers.filter(({ id }) => ways.includes(id)).map(({ name: label }) => label));
    }).catch(() => undefined);
  }, []);

  const username = details.username || cleanUsername(user.name);

  return <div className="account-page">
    <div className="account-hero">
      <Avatar id={user.id} initials={initials(user.name || "?")} imageUrl={avatarUrl} className="account-hero-avatar" />
      <div className="account-hero-text">
        <strong>{user.name}</strong>
        <span>@{username}</span>
        <small>{addressOf(user.email)}</small>
      </div>
    </div>

    <section className="account-card">
      <header><Icon name="user" /><div><h2>{t("Public profile")}</h2><p>{t("How people see you in chats and on your profile.")}</p></div></header>
      <form className="account-inline-form" onSubmit={saveName}>
        <label className="account-field">
          <span className="account-field-top"><span>{t("Display name")}</span><small>{name.length}/60</small></span>
          <span className="account-input-wrap"><input value={name} maxLength={60} placeholder={t("Your name")} onChange={(event) => setName(event.target.value)} /></span>
        </label>
        <button className="account-save" type="submit" disabled={busy || !name.trim() || name.trim() === user.name}>{t("Save name")}</button>
      </form>
      <form className="account-stack-form" onSubmit={saveDetails}>
        <label className="account-field">
          <span className="account-field-top"><span>{t("Username")}</span><small>{details.username.length}/30</small></span>
          <span className="account-input-wrap has-prefix"><b aria-hidden="true">@</b><input value={details.username} maxLength={30} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={t("username")} onChange={(event) => setDetails({ ...details, username: event.target.value.replace(/\s+/g, "").replace(/^@+/, "") })} /></span>
          <small className="account-hint">{t("Letters, numbers, dots and underscores. No spaces.")}</small>
        </label>
        <label className="account-field">
          <span className="account-field-top"><span>{t("Bio")}</span><small>{details.bio.length}/150</small></span>
          <span className="account-input-wrap"><textarea rows={3} value={details.bio} maxLength={150} placeholder={t("A few words about you")} onChange={(event) => setDetails({ ...details, bio: event.target.value })} /></span>
        </label>
        <button className="account-save is-wide" type="submit">{t("Save profile details")}</button>
      </form>
    </section>

    <ProfileLookCard user={user} avatarUrl={avatarUrl} onSaved={onSaved} onUser={onRenamed} />

    <ChannelCard user={user} />

    <AutomationCard />

    {!linkedKey() && !isPhoneAccount(user.email) && <section className="account-card">
      <header><Icon name="lock" /><div><h2>{t("Password")}</h2><p>{hasPassword ? t("Changing it signs out your other devices.") : t("You sign in with {ways}. Add a password to sign in with your email too.", { ways: (cameWith.length ? cameWith : loginProviders.map(({ name: label }) => label)).join(` ${t("or")} `) })}</p></div></header>
      <form className="account-stack-form" onSubmit={savePassword}>
        <input type="text" autoComplete="username" value={user.email} readOnly hidden />
        {hasPassword && <PasswordField label={t("Current password")} autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />}
        <PasswordField label={t("New password")} isNew autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        <button className="account-save is-wide" type="submit" disabled={busy || password.length < 12 || hasPassword && !current}>{hasPassword ? t("Change password") : t("Add password")}</button>
      </form>
    </section>}

    {status && <p className="settings-status account-status" role="status">{status}</p>}
  </div>;
}

export function SettingsPage({ user, avatarUrl = "", storage, notificationsOn, darkMode, showPresenceStatus, reelsAutoplay, loopReels, onToggleNotifications, onThemeMode, onTogglePresenceStatus, onToggleReelsAutoplay, onToggleLoopReels, onClearStorage, onSignOut, onOpenProfile, onDeleteAccount, onRenamed, chats, onToggleTheme, onChanged, startSection = null, onBack, onOpenChat }: {
  user: User;
  avatarUrl?: string;
  storage: StorageInfo;
  notificationsOn: boolean;
  darkMode: boolean;
  showPresenceStatus: boolean;
  reelsAutoplay: boolean;
  loopReels: boolean;
  onToggleNotifications: () => void;
  onThemeMode: (mode: Exclude<Prefs["themeMode"], "">) => void;
  onTogglePresenceStatus: () => void;
  onToggleReelsAutoplay: () => void;
  onToggleLoopReels: () => void;
  onClearStorage: () => void;
  onSignOut: () => void;
  onOpenProfile: () => void;
  onDeleteAccount: (confirmationEmail: string, proof?: string) => Promise<void>;
  onRenamed: (user: User) => void;
  chats: Chat[];
  onToggleTheme: (x: number, y: number) => void;
  onChanged: () => void;
  startSection?: Section | null;
  onBack?: () => void;
  onOpenChat?: (chatId: string) => void;
}) {
  const prefs = usePrefs();
  const [section, setSection] = useState<Section | null>(startSection);
  // Tablets on their side and computers show the list and the chosen setting together.
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)");
    const change = () => setWide(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const [query, setQuery] = useState("");
  const [showQr, setShowQr] = useState(false);
  // Back goes from one setting to the list of settings first.
  const [cameFrom, setCameFrom] = useState<Section | null>(null);
  const openSub = (next: Section) => { setCameFrom(section); setSection(next); };
  const goUp = () => { goingUp.current = true; setSection(cameFrom); setCameFrom(null); };
  // A setting opens at its top; going back continues where the list was.
  const pageRef = useRef<HTMLElement>(null);
  const goingUp = useRef(false);
  const places = useRef(new Map<Section | null, number>());
  useLayoutEffect(() => {
    const box = pageRef.current?.closest<HTMLElement>(".main-content");
    if (!box || wide) return;
    if (goingUp.current || section === null) box.scrollTop = places.current.get(section) ?? 0;
    else box.scrollTop = 0;
    goingUp.current = false;
    const keep = () => places.current.set(section, box.scrollTop);
    box.addEventListener("scroll", keep, { passive: true });
    return () => box.removeEventListener("scroll", keep);
  }, [section, wide]);
  useLayer(goUp, (cameFrom !== null || !wide) && section !== null && section !== startSection);
  const [privacy, setPrivacy] = useState<PrivacySettings | null>(null);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  // Null until the server asks who this is: a sign-in older than a few minutes is not enough to delete an account.
  const [deletePassword, setDeletePassword] = useState<string | null>(null);
  // A phone account is confirmed with its number. Digits only, with or without the country code: +91 98765 43210 and 9876543210 both count.
  const phoneAccount = isPhoneAccount(user.email);
  const typedDigits = confirmationEmail.replace(/\D/g, "");
  const emailMatches = phoneAccount ? typedDigits.length >= 7 && user.email.split("@")[0].endsWith(typedDigits) : confirmationEmail.trim().toLowerCase() === user.email.toLowerCase();
  useEffect(() => {
    if (isSupabaseChatMode || (section !== "privacy" && section !== "data")) return;
    let active = true;
    setLoadError("");
    api.getSettings(user.id).then((settings) => {
      if (!active) return;
      setPrivacy(settings.privacy);
      setUsage(settings.usage);
    }).catch((cause: unknown) => { if (active) setLoadError(errorText(cause, t("Could not load these settings."))); });
    return () => { active = false; };
  }, [section, user.id, storage.messages]);
  const closeDeleteDialog = () => {
    if (deleting) return;
    setDeleteDialogOpen(false);
    setConfirmationEmail("");
    setDeleteError("");
    setDeletePassword(null);
  };
  const submitDelete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!emailMatches || deleting) return;
    setDeleting(true);
    setDeleteError("");
    const email = phoneAccount ? user.email : confirmationEmail.trim();
    try {
      if (deletePassword === null) await onDeleteAccount(email);
      else await (await import("../../services/supabase")).proveIt(user.email, deletePassword, (proof) => onDeleteAccount(email, proof));
    } catch (cause) {
      const unsure = cause instanceof ApiError && cause.code === "confirm_identity";
      if (unsure) setDeletePassword("");
      setDeleteError(unsure ? t("Type your password to confirm. No password? Sign out, sign in again, then delete.") : errorText(cause, t("Could not delete this account. Try again.")));
      setDeleting(false);
    }
  };
  const toggleRow = (icon: IconName, title: string, description: string, checked: boolean, onClick: () => void) =>
    <ToggleRow icon={icon} title={title} description={description} checked={checked} onClick={onClick} />;
  const current = sections.find((item) => item.id === section);
  const needle = query.trim().toLowerCase();
  // A search puts a screen named by what was typed first, above the ones that only mention it.
  const rank = (item: (typeof sections)[number]) => Math.min(...[item.title, t(item.title)].map((title) => title.toLowerCase()).map((title) => title === needle ? 0 : title.startsWith(needle) ? 1 : title.includes(needle) ? 2 : 3));
  const found = sections.filter((item) => (needle || !item.parent) && !(isSupabaseChatMode && item.local) && `${item.title} ${item.description} ${t(item.title)} ${t(item.description)} ${item.words}`.toLowerCase().includes(needle));
  const listed = needle ? [...found].sort((one, other) => rank(one) - rank(other)) : found;
  // The two things under the list are searched like the rows in it.
  const says = (...words: string[]) => words.join(" ").toLowerCase().includes(needle);
  const signOutRow = says("Sign out", "You can sign in again at any time", t("Sign out"), t("You can sign in again at any time"), "log out logout");
  const historyRow = !isSupabaseChatMode && says("History", "Watched, saved, liked and HD videos", t("History"), t("Watched, saved, liked and HD videos"), "watch interested reels");
  const buildRow = says("INChat", "Messages, stories and reels", t("Messages, stories and reels"), "Version", t("Version {version}", { version: import.meta.env.VITE_APP_VERSION }));
  const { username: handle, openPage } = useSocial();
  const [goesBefore, goesAfter] = t("Everything in {address} goes for good: posts, reels, stories, notes, messages, calls, contacts, settings and files.").split("{address}");

  return <section ref={pageRef} className={`page-section settings-page tg-settings${wide ? " is-wide" : ""}`}>
    {(!current || wide) && <div className="settings-screen is-root">
      <div className="tg-head">
        {onBack && <button type="button" className="icon-button" aria-label={t("Back")} onClick={onBack}><Icon name="back" /></button>}
        <h1>{t("Settings")}</h1>
        <button type="button" className="icon-button" aria-label={t("My QR code")} onClick={() => setShowQr(true)}><Icon name="qr" /></button>
      </div>
      <label className="search-box"><Icon name="search" size={19} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search settings")} aria-label={t("Search settings")} /></label>
      {!needle && <div className="settings-hero">
        <span className="settings-hero-avatar">
          <ProfileAvatarButton userId={user.id} name={user.name} initials={initials(user.name)} imageUrl={avatarUrl} className="settings-hero-avatar-link" avatarClassName="profile-avatar" onOpenProfile={onOpenProfile} />
          <button type="button" className="settings-hero-camera" aria-label={t("Change profile photo")} onClick={onOpenProfile}><Icon name="camera" size={16} /></button>
        </span>
        <strong className="settings-hero-name" title={user.name}>{user.name}</strong>
        <span className="settings-hero-meta"><small title={addressOf(user.email)}>{addressOf(user.email)}</small><small>@{handle}</small></span>
      </div>}
      {(listed.length > 0 || !(signOutRow || buildRow || historyRow)) && <div className="settings-group surface-card">
        {listed.map((item) => <button type="button" className="setting-row setting-row-action" key={item.id} aria-current={wide && (section === item.id || current?.parent === item.id) ? "true" : undefined} onClick={() => { setCameFrom(null); setSection(item.id); }}>
          <span className="setting-icon is-tinted" style={{ background: item.color }}><Icon name={item.icon} size={18} /></span>
          <span className="setting-copy"><strong>{t(item.title)}</strong><small>{t(item.description)}</small></span>
          <Icon name="chevron" size={18} className="setting-chevron" />
        </button>)}
        {!listed.length && <p className="tg-empty">{t("No setting matches that.")}</p>}
      </div>}
      {historyRow && <div className="settings-group surface-card">
        <SettingRow icon="history" title={t("History")} description={t("Watched, saved, liked and HD videos")} onClick={() => openPage("History")} />
      </div>}
      {!needle && !isSupabaseChatMode && <AccountsGroup user={user} avatarUrl={avatarUrl} />}
      {(signOutRow || buildRow) && <div className="settings-group surface-card">
        {signOutRow && <SettingRow icon="user" title={t("Sign out")} description={t("You can sign in again at any time")} onClick={onSignOut} />}
        {buildRow && <div className="settings-build"><Logo height={44} /><span><strong>INChat</strong><small>{t("Messages, stories and reels")}</small></span><small className="build-version">{t("Version {version}", { version: import.meta.env.VITE_APP_VERSION })}</small></div>}
      </div>}
    </div>}
    {wide && !current && <div className="settings-empty"><Logo height={84} /><p>{t("Choose a setting")}</p></div>}
    {current && <div className="settings-screen" key={current.id}>
      <div className="settings-screen-head">
        <button type="button" className="icon-button" aria-label={t("Back to settings")} onClick={() => startSection && section === startSection && onBack ? onBack() : goUp()}><Icon name="back" /></button>
        <h1>{t(current.title)}</h1>
      </div>
      <div className="settings-group surface-card">
        {section === "account" && <>
          <AccountSection user={user} avatarUrl={avatarUrl} onRenamed={onRenamed} onSaved={onChanged} />
          {/* Off when any card was closed with its cross; turning it on brings every card back. */}
          <ToggleRow icon="check" title={t("Show setup tips")} description={t("The cards on your profile that help you finish setting it up. Turn on to bring back the ones you closed.")} checked={!prefs.hiddenTips.length} onClick={() => setPrefs({ hiddenTips: prefs.hiddenTips.length ? [] : [...setupTips] })} />
          <div className="account-delete-area"><button className="account-delete-button" type="button" onClick={() => { setDeleteDialogOpen(true); setConfirmationEmail(""); setDeleteError(""); }}>{t("Delete my account")}</button><small>{t("Your chats, posts and media are removed for good. Your email stays registered for signing in.")}</small></div>
        </>}
        {section === "notifications" && <>
          {toggleRow("bell", t("Notifications"), t("Messages and calls, also while INChat is closed"), notificationsOn, onToggleNotifications)}
          <PushHint key={String(notificationsOn)} userId={user.id} on={notificationsOn} />
          <MuteAll />
          {onAndroid() && (onHomeScreen()
            ? <SettingRow icon="power" title={t("Background, auto start and tone")} description={t("The phone's own permissions, so that messages ring while INChat is closed")} onClick={openPhoneSetup} />
            : <SettingRow icon="download" title={t("Get the INChat app")} description={t("Its own message sound, also with the screen off")} onClick={() => { window.location.href = "/get/"; }} />)}
          {toggleRow("eye", t("Message preview"), t("Show the message text inside alerts"), prefs.messagePreview, () => setPrefs({ messagePreview: !prefs.messagePreview }))}
          {toggleRow("volumeUp", t("Message sound"), t("Play a tone for new messages"), prefs.messageSound, () => setPrefs({ messageSound: !prefs.messageSound }))}
          {toggleRow("call", t("Call sound"), t("Ring for incoming calls"), prefs.callSound, () => setPrefs({ callSound: !prefs.callSound }))}
          {toggleRow("chat", t("Badge counter"), t("Unread count on the Chats tab and page title"), prefs.badgeCount, () => setPrefs({ badgeCount: !prefs.badgeCount }))}
          <p className="settings-hint">{t("Mute a single chat from its ⋮ menu. While INChat is open, its sound follows the media volume of the phone.")}</p>
        </>}
        {section === "permissions" && <PermissionsPage notificationsOn={notificationsOn} onNotifications={onToggleNotifications} onOpenNotifications={() => openSub("notifications")} />}
        {section === "privacy" && (isSupabaseChatMode ? <OlderTwoFactor /> : <PrivacySection userId={user.id} privacy={privacy} showPresence={showPresenceStatus} onPresence={onTogglePresenceStatus} onPrivacy={setPrivacy} onError={setLoadError} onOpen={openSub} />)}
        {section === "twoStep" && isPhoneAccount(user.email) && <p className="settings-hint">{t("Two-step sign-in is not ready for accounts that sign in with a phone number. The text message code is the lock for now.")}</p>}
        {section === "twoStep" && !isPhoneAccount(user.email) && <TwoFactorSettings user={user} older={linkedKey() ? <p className="settings-hint">{t("This account uses an earlier kind of two-step sign-in. Change it on a device where you signed in with your password.")}</p> : <OlderTwoFactor />} />}
        {section === "passcode" && <PasscodeSettings name={user.name} />}
        {section === "blocked" && <BlockedUsers userId={user.id} onChanged={onChanged} />}
        {section === "data" && <>
          {usage && <UsageChart usage={usage} />}
          <DeviceCache />
          <SettingRow icon="storage" title={t("Storage usage")} description={t("What this device keeps, by kind and by chat")} onClick={() => openSub("storage")} />
          <SettingRow icon="chart" title={t("Data usage")} description={t("Sent and received, by network")} onClick={() => openSub("dataUsage")} />
          <LoadSettings />
          <SettingRow icon="download" title={t("Auto-download media")} description={t("What loads by itself on mobile data, Wi-Fi and roaming")} onClick={() => openSub("autoDownload")} />
          <ToggleRow icon="power" title={t("Power saving")} description={t("Turns off animations and effects")} checked={prefs.powerSaving} onClick={() => setPrefs({ powerSaving: !prefs.powerSaving })} />
          <SettingRow icon="tune" title={t("Power saving options")} description={t("What may move, low battery, screen speed")} onClick={() => openSub("power")} />
          {toggleRow("movie", t("Reels autoplay"), t("Automatically play the active reel"), reelsAutoplay, onToggleReelsAutoplay)}
          {toggleRow("movie", t("Loop Reels"), t("Repeat each video when it ends"), loopReels, onToggleLoopReels)}
          {toggleRow("down", t("Reels auto scroll"), t("Move to the next reel when one ends"), prefs.reelsAutoScroll, () => setPrefs({ reelsAutoScroll: !prefs.reelsAutoScroll }))}
          <div className="storage-summary">
            <button className="danger-button" type="button" onClick={onClearStorage}>{t("Clear my message and call history")}</button>
            <small className="storage-preserve-note">{t("Only your account view is cleared; other participants keep their messages.")}</small>
          </div>
        </>}
        {section === "power" && <PowerSettings />}
        {section === "storage" && <StorageUsageScreen userId={user.id} chats={chats} />}
        {section === "dataUsage" && <DataUsageScreen />}
        {section === "autoDownload" && <AutoDownloadScreen />}
        {section === "appearance" && <ChatSettings userId={user.id} user={user} avatarUrl={avatarUrl} onChanged={onChanged} onUser={onRenamed} darkMode={darkMode} onThemeMode={onThemeMode} onToggleTheme={onToggleTheme} />}
        {section === "deleting" && <DeleteSettings />}
        {section === "lists" && <PeopleListsSettings userId={user.id} chats={chats} />}
        {section === "hiddenWords" && <HiddenWordsSettings userId={user.id} />}
        {section === "archive" && <StoryArchiveSettings userId={user.id} />}
        {section === "collections" && <CollectionsSettings userId={user.id} />}
        {section === "folders" && <FolderSettings chats={chats} />}
        {section === "privacy" && <EncryptionSettings />}
        {section === "devices" && <DeviceSettings />}
        {section === "calls" && <CallSettings onDevices={() => openSub("devices")} />}
        {section === "drafts" && <DraftsSettings chats={chats} onOpen={(chatId) => onOpenChat?.(chatId)} />}
        {section === "stickers" && <StickerSettings />}
        {section === "language" && <LanguageSettings />}
        {section === "help" && <HelpSettings />}
        {isSupabaseChatMode && (section === "privacy" || section === "data") && <p className="settings-hint">{t("Some of these settings are not available here yet.")}</p>}
        {loadError && <p className="feed-error" role="alert">{loadError}</p>}
      </div>
    </div>}
    {showQr && <MyQrCode onClose={() => setShowQr(false)} />}
    {deleteDialogOpen && <Sheet title={t("Delete your account?")} onClose={closeDeleteDialog} question>
      <form className="sheet-form" onSubmit={submitDelete}>
        <span className="question-icon is-danger" aria-hidden="true"><Icon name="delete" size={24} /></span>
        <strong className="question-title">{t("Delete your account?")}</strong>
        <p className="question-text">{goesBefore}<b>{addressOf(user.email)}</b>{goesAfter} {t(phoneAccount ? "Your number stays, so you can sign in again and start fresh." : "Your email and password stay, so you can sign in again and start fresh.")}</p>
        <label>{phoneAccount ? t("Type your phone number to continue") : t("Type your account email to continue")}<input type={phoneAccount ? "tel" : "email"} value={confirmationEmail} onChange={(event) => setConfirmationEmail(event.target.value)} placeholder={addressOf(user.email)} autoComplete="off" autoFocus /></label>
        {deletePassword !== null && <PasswordField label={t("Password")} autoFocus autoComplete="current-password" value={deletePassword} onChange={(event) => { setDeletePassword(event.target.value); setDeleteError(""); }} />}
        {deleteError && <p className="feed-error" role="alert">{deleteError}</p>}
        <div className="tg-sheet-actions"><button type="button" disabled={deleting} onClick={closeDeleteDialog}>{t("Keep it")}</button><button className="is-danger" type="submit" disabled={!emailMatches || deleting || deletePassword === ""}>{deleting ? t("Deleting…") : t("Delete")}</button></div>
      </form>
    </Sheet>}
  </section>;
}
