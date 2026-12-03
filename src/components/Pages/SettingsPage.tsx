import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { StorageInfo, User } from "../../types";
import type { IconName } from "../../types";

type TotpSetup = { factorId: string; qrCode: string; secret: string };
const loadSupabase = async () => (await import("../../services/supabase")).supabase;

function TwoFactorSettings() {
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
      if (active) setError(cause instanceof Error ? cause.message : "Could not load authenticator settings.");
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
      setError(cause instanceof Error ? cause.message : "Could not start authenticator setup.");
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
      setError("Enter the six-digit code from your authenticator app.");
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
      setError(cause instanceof Error ? cause.message : "The authenticator code could not be verified.");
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
      setError(cause instanceof Error ? cause.message : "Could not cancel authenticator setup.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!factorId || !/^\d{6}$/.test(code)) {
      setError("Enter a current six-digit authenticator code to turn off two-step verification.");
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
      setError(cause instanceof Error ? cause.message : "Could not disable two-step verification.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="two-factor-settings">
    <div className="setting-row">
      <span className="setting-icon"><Icon name="lock" size={19} /></span>
      <span className="setting-copy"><strong>Two-step verification</strong><small>{enabled ? "Authenticator app is connected to this account." : "Add a time-based authenticator code to sign in."}</small></span>
      <span className={`security-status-badge${enabled ? " is-enabled" : ""}`}>{enabled ? "ON" : "OFF"}</span>
    </div>
    {setup && <div className="totp-setup">
      <p>Scan this QR code with an authenticator app, or enter the setup key manually.</p>
      <img className="totp-qr" src={setup.qrCode} alt="Authenticator setup QR code" />
      <code className="totp-secret">{setup.secret}</code>
      <label>Six-digit code<input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
      <div className="security-actions">
        <button className="primary-button" type="button" disabled={busy} onClick={() => void confirmSetup()}>{busy ? "Verifying…" : "Verify and enable"}</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => void cancelSetup()}>Cancel setup</button>
      </div>
    </div>}
    {enabled && !setup && <>
      <label className="totp-code-label">Authenticator code to disable<input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} /></label>
      <button className="text-button" type="button" disabled={busy} onClick={() => void disable()}>{busy ? "Checking…" : "Turn off two-step verification"}</button>
    </>}
    {!enabled && !setup && <button className="primary-button" type="button" disabled={busy} onClick={() => void beginSetup()}>{busy ? "Preparing…" : "Set up authenticator"}</button>}
    {error && <p className="feed-error" role="alert">{error}</p>}
  </div>;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Toggle({ checked, onClick, label }: { checked: boolean; onClick: () => void; label: string }) {
  return <button className={`toggle${checked ? " checked" : ""}`} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={(event) => { event.stopPropagation(); onClick(); }}><span /></button>;
}

function SettingRow({ icon, title, description, trailing, onClick }: { icon: IconName; title: string; description: string; trailing?: ReactNode; onClick?: () => void }) {
  const contents = <>
    <span className="setting-icon"><Icon name={icon} size={19} /></span>
    <span className="setting-copy"><strong>{title}</strong><small>{description}</small></span>
    {trailing ?? <Icon name="chevron" size={18} className="setting-chevron" />}
  </>;
  return onClick
    ? <button className="setting-row setting-row-action" type="button" onClick={onClick}>{contents}</button>
    : <div className="setting-row">{contents}</div>;
}

export function SettingsPage({ user, avatarUrl = "", storage, notificationsOn, darkMode, showPresenceStatus, reelsAutoplay, loopReels, onToggleNotifications, onToggleDarkMode, onTogglePresenceStatus, onToggleReelsAutoplay, onToggleLoopReels, onClearStorage, onSignOut, onOpenProfile, onDeleteAccount }: {
  user: User;
  avatarUrl?: string;
  storage: StorageInfo;
  notificationsOn: boolean;
  darkMode: boolean;
  showPresenceStatus: boolean;
  reelsAutoplay: boolean;
  loopReels: boolean;
  onToggleNotifications: () => void;
  onToggleDarkMode: () => void;
  onTogglePresenceStatus: () => void;
  onToggleReelsAutoplay: () => void;
  onToggleLoopReels: () => void;
  onClearStorage: () => void;
  onSignOut: () => void;
  onOpenProfile: () => void;
  onDeleteAccount: (confirmationEmail: string) => Promise<void>;
}) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const emailMatches = confirmationEmail.trim().toLowerCase() === user.email.toLowerCase();
  const closeDeleteDialog = () => {
    if (deleting) return;
    setDeleteDialogOpen(false);
    setConfirmationEmail("");
    setDeleteError("");
  };
  const submitDelete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!emailMatches || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await onDeleteAccount(confirmationEmail.trim());
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete this account. Try again.");
      setDeleting(false);
    }
  };
  return <section className="page-section settings-page">
    <div className="page-intro"><div><h1>Settings</h1></div></div>
    <div className="settings-profile surface-card">
      <ProfileAvatarButton userId={user.id} name={user.name} initials={initials(user.name)} imageUrl={avatarUrl} bg="#e2f3e8" fg="#159b62" className="settings-profile-avatar-link" avatarClassName="profile-avatar" onOpenProfile={onOpenProfile} />
      <span className="profile-details"><strong>{user.name}</strong><small>{user.email}</small></span>
      <button className="profile-edit" type="button" onClick={onOpenProfile}><Icon name="user" size={14} />View profile</button>
    </div>
    <div className="settings-columns">
      <div className="settings-group surface-card">
        <div className="settings-group-title">PREFERENCES</div>
        <SettingRow icon="bell" title="Notifications" description="Browser alerts for incoming messages" trailing={<Toggle checked={notificationsOn} onClick={onToggleNotifications} label="Toggle notifications" />} />
        <SettingRow icon="palette" title="Appearance" description="Switch between dark and light mode" trailing={<Toggle checked={darkMode} onClick={onToggleDarkMode} label="Toggle dark mode" />} />
        <SettingRow icon="eye" title="Chat presence" description="Show online/offline status in chats on this device" trailing={<Toggle checked={showPresenceStatus} onClick={onTogglePresenceStatus} label="Toggle chat presence status" />} />
        <SettingRow icon="movie" title="Reels autoplay" description="Automatically play the active reel" trailing={<Toggle checked={reelsAutoplay} onClick={onToggleReelsAutoplay} label="Toggle Reels autoplay" />} />
        <SettingRow icon="movie" title="Loop Reels" description="Repeat each video when it reaches the end" trailing={<Toggle checked={loopReels} onClick={onToggleLoopReels} label="Toggle Reels loop" />} />
      </div>
      <div className="settings-group surface-card">
        <div className="settings-group-title">SECURITY</div>
        <TwoFactorSettings />
      </div>
      <div className="settings-group surface-card">
        <div className="settings-group-title">ACCOUNT & STORAGE</div>
        <div className="storage-summary">
          <div className="storage-summary-heading"><span className="setting-icon"><Icon name="storage" size={19} /></span><span className="setting-copy"><strong>Shared local storage</strong><small>SQLite database and uploaded files · saved on this computer</small></span><strong className="storage-size">{formatBytes(storage.databaseBytes + (storage.mediaBytes ?? 0))}</strong></div>
          <div className="storage-counts" aria-label="Shared local data metrics">
            <span className="storage-metric"><strong>{storage.users}</strong><small>Accounts</small></span>
            <span className="storage-metric"><strong>{storage.pendingRequests}</strong><small>Pending</small></span>
            <span className="storage-metric"><strong>{storage.connections}</strong><small>Connections</small></span>
            <span className="storage-metric"><strong>{storage.messages}</strong><small>Messages</small></span>
            <span className="storage-metric"><strong>{storage.calls}</strong><small>Calls</small></span>
            <span className="storage-metric"><strong>{storage.stories ?? 0}</strong><small>Updates</small></span>
            <span className="storage-metric"><strong>{storage.mediaFiles ?? 0}</strong><small>Media files</small></span>
            <span className="storage-metric"><strong>{storage.posts ?? 0}</strong><small>Posts</small></span>
            <span className="storage-metric"><strong>{storage.reels ?? 0}</strong><small>Reels</small></span>
            <span className="storage-metric"><strong>{storage.notes ?? 0}</strong><small>Notes</small></span>
          </div>
          <button className="danger-button" type="button" onClick={onClearStorage}>Clear my message and call history</button>
          <small className="storage-preserve-note">Only your account view is cleared; other participants keep their messages.</small>
        </div>
        <div className="account-delete-area"><button className="account-delete-button" type="button" onClick={() => { setDeleteDialogOpen(true); setConfirmationEmail(""); setDeleteError(""); }}>Delete local account data</button><small>This removes local app data and media; your Supabase sign-in identity remains.</small></div>
        <SettingRow icon="user" title="Sign out" description="Keep your account and history on this computer" onClick={onSignOut} />
        <div className="settings-build"><span className="brand-mark small-mark">IN</span><span><strong>INChat</strong><small>Local two-app demo</small></span><small className="build-version">VERSION 1.0</small></div>
      </div>
    </div>
    {deleteDialogOpen && <div className="profile-delete-backdrop" onClick={closeDeleteDialog}>
      <form className="profile-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onSubmit={submitDelete} onClick={(event) => event.stopPropagation()}>
        <div className="profile-delete-icon"><Icon name="delete" size={22} /></div>
        <h2 id="delete-account-title">Delete your account?</h2>
        <p>This permanently removes local app data for <strong>{user.email}</strong>, including posts and reels, updates, notes, messages, calls, connections, settings, and uploaded media. Your Supabase sign-in identity is not deleted by this action.</p>
        <label className="delete-confirm-label">Type your account email to continue<input type="email" value={confirmationEmail} onChange={(event) => setConfirmationEmail(event.target.value)} placeholder={user.email} autoComplete="off" autoFocus /></label>
        <small className="delete-demo-warning">This action deletes records from the local SQLite demo only. Supabase account deletion still requires a server-side admin function.</small>
        {deleteError && <p className="feed-error" role="alert">{deleteError}</p>}
        <div className="profile-delete-actions"><button type="button" disabled={deleting} onClick={closeDeleteDialog}>Keep data</button><button className="account-delete-confirm" type="submit" disabled={!emailMatches || deleting}>{deleting ? "Deleting…" : "Delete local data"}</button></div>
      </form>
    </div>}
  </section>;
}
