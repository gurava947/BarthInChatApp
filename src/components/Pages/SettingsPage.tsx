import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ProfileAvatarButton } from "../Avatar/ProfileAvatarButton";
import { Icon } from "../Icon";
import type { StorageInfo, User } from "../../types";
import type { IconName } from "../../types";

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
          <button className="danger-button" type="button" onClick={onClearStorage}>Clear messages and call history</button>
          <small className="storage-preserve-note">Account identities and accepted connections are kept.</small>
        </div>
        <div className="account-delete-area"><button className="account-delete-button" type="button" onClick={() => { setDeleteDialogOpen(true); setConfirmationEmail(""); setDeleteError(""); }}>Delete account</button><small>This permanently removes your account and its data from this local demo.</small></div>
        <SettingRow icon="user" title="Sign out" description="Keep your account and history on this computer" onClick={onSignOut} />
        <div className="settings-build"><span className="brand-mark small-mark">IN</span><span><strong>INChat</strong><small>Local two-app demo</small></span><small className="build-version">VERSION 1.0</small></div>
      </div>
    </div>
    {deleteDialogOpen && <div className="profile-delete-backdrop" onClick={closeDeleteDialog}>
      <form className="profile-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onSubmit={submitDelete} onClick={(event) => event.stopPropagation()}>
        <div className="profile-delete-icon"><Icon name="delete" size={22} /></div>
        <h2 id="delete-account-title">Delete your account?</h2>
        <p>This permanently removes <strong>{user.email}</strong>, your posts and reels, 24-hour updates, notes, messages, calls, connections, settings, and your uploaded media. This cannot be undone.</p>
        <label className="delete-confirm-label">Type your account email to continue<input type="email" value={confirmationEmail} onChange={(event) => setConfirmationEmail(event.target.value)} placeholder={user.email} autoComplete="off" autoFocus /></label>
        <small className="delete-demo-warning">This local demo uses email-only sign-in; this confirmation helps prevent mistakes but is not production-grade identity verification.</small>
        {deleteError && <p className="feed-error" role="alert">{deleteError}</p>}
        <div className="profile-delete-actions"><button type="button" disabled={deleting} onClick={closeDeleteDialog}>Keep account</button><button className="account-delete-confirm" type="submit" disabled={!emailMatches || deleting}>{deleting ? "Deleting…" : "Permanently delete"}</button></div>
      </form>
    </div>}
  </section>;
}
