import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { t } from "../../i18n";
import { useFloating } from "../../hooks/useFloating";
import { useFace } from "../../utils/faces";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import { ChatWall } from "../Chats/ChatWall";
import { Sheet, Skin } from "../Chats/Dialogs";
import { followsApp, themeIdOf } from "../../data/chatThemes";
import { themeById, themeVariables } from "../../theme/themes";
import { usePrefs } from "../../utils/prefs";
import type { ChatTheme } from "../../types";
import { useLayer } from "../../utils/layers";
import { ringBack } from "../../utils/callSounds";

type CallOverlayProps = {
  peerOnline: boolean;
  /** What the chat with this person looks like; the call looks the same. */
  theme: ChatTheme;
  darkMode: boolean;
  viewerId: string;
  call: {
    peerId: string;
    peerName: string;
    kind: "voice" | "video";
    direction: "incoming" | "outgoing";
    status: "incoming" | "outgoing" | "connecting" | "connected";
    connectedAt: number | null;
  };
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraEnabled: boolean;
  cameraSwitchSupported: boolean;
  cameraFacing: "user" | "environment";
  presenceHidden?: boolean;
  noiseSuppression: boolean;
  audioTouchUp: boolean;
  audioSettingsSupport: { noiseSuppression: boolean; audioTouchUp: boolean };
  error: string;
  onAccept: () => Promise<void>;
  onFinish: () => void;
  onToggleMicrophone: () => void;
  onToggleCamera: () => void;
  onToggleCameraFacing: () => Promise<void>;
  loudSpeaker: boolean;
  /** Where the sound comes out, for browsers that let a page choose it. */
  sinkId: string;
  onToggleSpeaker: () => Promise<void>;
  ringMuted: boolean;
  onMuteRing: () => void;
  onToggleNoiseSuppression: () => Promise<void>;
  onToggleAudioTouchUp: () => Promise<void>;
  onError: (message: string) => void;
};

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("");
}

function ControlButton({ icon, label, active = false, danger = false, onClick, disabled = false }: {
  icon: "callEnd" | "mic" | "micOff" | "video" | "videoOff" | "flipCamera" | "volumeUp" | "volumeOff" | "call";
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return <button className={`call-control${active ? " is-active" : ""}${danger ? " is-danger" : ""}`} type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}>
    <span className="call-control-icon"><Icon name={icon} size={25} /></span>
  </button>;
}

function AudioSetting({ title, description, checked, supported, disabled, icon, onClick }: {
  title: string;
  description: string;
  checked: boolean;
  supported: boolean;
  disabled: boolean;
  icon: "noiseSuppression" | "touchUp" | "volumeOff";
  onClick: () => void;
}) {
  return <div className="call-setting-row">
    <span className="call-setting-icon"><Icon name={icon} size={20} /></span>
    <span className="call-setting-copy"><strong>{title}</strong><small>{supported ? description : t("Not supported by this browser")}</small></span>
    <button className={`toggle${checked ? " checked" : ""}`} type="button" role="switch" aria-checked={checked} aria-label={title} disabled={disabled || !supported} onClick={onClick}><span /></button>
  </div>;
}

/** Whole seconds since a moment, counted here so that only the call screen is drawn again each second. */
function useSecondsSince(at: number | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (at === null) return;
    const timer = window.setInterval(() => tick((turn) => turn + 1), 1000);
    return () => window.clearInterval(timer);
  }, [at]);
  return at === null ? 0 : Math.max(0, Math.floor((Date.now() - at) / 1000));
}

export function CallOverlay({
  peerOnline,
  theme,
  darkMode,
  viewerId,
  call,
  localStream,
  remoteStream,
  muted,
  cameraEnabled,
  cameraSwitchSupported,
  cameraFacing,
  presenceHidden = false,
  noiseSuppression,
  audioTouchUp,
  audioSettingsSupport,
  error,
  onAccept,
  onFinish,
  onToggleMicrophone,
  onToggleCamera,
  onToggleCameraFacing,
  loudSpeaker,
  sinkId,
  onToggleSpeaker,
  ringMuted,
  onMuteRing,
  onToggleNoiseSuppression,
  onToggleAudioTouchUp,
  onError,
}: CallOverlayProps) {
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [localPreviewBlocked, setLocalPreviewBlocked] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const peerPhoto = useFace(call.peerId);
  const elapsed = useSecondsSince(call.connectedAt);
  // A call that is ringing here shows as a card at the top until it is answered or tapped.
  const ringing = call.status === "incoming" && !opened;
  const small = minimized && call.status !== "incoming";
  const withPicture = call.kind === "video" && Boolean(remoteStream);
  const prefs = usePrefs();
  const themeId = themeIdOf(theme, prefs.colorTheme);
  // Over a moving picture the glass is dark, so that white words can be read on it.
  const night = darkMode || withPicture;
  const skin = useMemo(() => themeVariables(themeById(themeId), night) as CSSProperties, [themeId, night]);
  const ownWall = theme.wallpaper !== "none" || !followsApp(theme);
  const floating = useFloating(small, withPicture ? 1.36 : 0.5, withPicture ? { start: 160, least: 104, most: 1200 } : { start: 216, least: 176, most: 420 }, () => setMinimized(false));
  const full = !small && !ringing;
  const popOut = () => {
    const video = remoteVideo.current;
    if (!video) return;
    void (document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture()).catch(() => onError(t("This browser could not open the small window.")));
  };
  // Escape, and so the phone's Back button, makes the call small instead of leaving it.
  useLayer(() => { if (call.status === "incoming") setOpened(false); else setMinimized(true); }, full);
  // The screen stays on during a call.
  useEffect(() => {
    if (call.status !== "connected" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const keep = () => { if (!document.hidden) void navigator.wakeLock.request("screen").then((next) => { if (over) void next.release(); else lock = next; }).catch(() => undefined); };
    keep();
    document.addEventListener("visibilitychange", keep);
    return () => { over = true; document.removeEventListener("visibilitychange", keep); void lock?.release().catch(() => undefined); };
  }, [call.status]);

  useEffect(() => {
    if (remoteAudio.current && remoteStream) {
      // Given again, the same sound would break off for a moment each time the call is made small.
      if (remoteAudio.current.srcObject !== remoteStream) remoteAudio.current.srcObject = remoteStream;
      remoteAudio.current.muted = speakerMuted;
      void remoteAudio.current.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
    }
    if (call.kind === "video" && remoteVideo.current && remoteStream) {
      if (remoteVideo.current.srcObject !== remoteStream) remoteVideo.current.srcObject = remoteStream;
      remoteVideo.current.muted = true;
      void remoteVideo.current.play().catch(() => undefined);
    }
  }, [call.kind, minimized, remoteStream, speakerMuted]);
  useEffect(() => {
    const sound = remoteAudio.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (sinkId) void sound?.setSinkId?.(sinkId).catch(() => onError(t("The speaker could not be switched.")));
  }, [sinkId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The caller hears it ring until the other side answers.
  useEffect(() => { if (call.status === "outgoing" && !speakerMuted) return ringBack(); }, [call.status, speakerMuted]);

  useEffect(() => {
    if (!localVideo.current || !localStream) return;
    if (localVideo.current.srcObject !== localStream) localVideo.current.srcObject = localStream;
    void localVideo.current.play().then(() => setLocalPreviewBlocked(false)).catch(() => setLocalPreviewBlocked(true));
  }, [localStream, small, remoteStream]);

  const enablePlayback = () => {
    if (remoteAudio.current) void remoteAudio.current.play().then(() => setPlaybackBlocked(false)).catch(() => onError(t("The browser could not play the remote call audio.")));
  };
  const enableLocalPreview = () => {
    if (localVideo.current) void localVideo.current.play().then(() => setLocalPreviewBlocked(false)).catch(() => setLocalPreviewBlocked(true));
  };
  const accept = () => { void onAccept().catch((cause: unknown) => onError(cause instanceof Error ? cause.message : t("Could not answer the call."))); };
  const runSetting = (action: () => Promise<void>) => {
    void action().catch((cause: unknown) => onError(cause instanceof Error ? cause.message : t("Could not update call audio settings.")));
  };
  const status = call.status === "incoming"
    ? t(call.kind === "video" ? "Incoming video call" : "Incoming voice call")
    : call.status === "outgoing"
      ? peerOnline || presenceHidden ? t("Ringing…") : t("Waiting for them to come online…")
      : call.status === "connected"
        ? formatDuration(elapsed)
        : t("Contacting…");

  const dialing = call.status === "outgoing" || call.status === "connecting";
  return <Skin.Provider value={skin}><div ref={floating.box} className={`call-overlay skin${night ? " theme-dark" : ""}${dialing ? " is-dialing" : ""}${call.kind === "video" ? " video-call-overlay" : ""}${small ? ` is-small call-mini-bar${withPicture ? " has-picture" : ""}${floating.moving ? " is-moving" : ""}` : ""}${ringing ? " is-ringing" : ""}`} style={{ ...skin, ...floating.style }} {...floating.drag}>
    <section className={`call-window${call.kind === "video" ? " immersive-video-call" : " immersive-audio-call"}`} role={full ? "dialog" : "group"} aria-modal={full ? true : undefined} aria-label={t(call.kind === "video" ? "video call with {name}" : "voice call with {name}", { name: call.peerName })}>
      {full && <header className="call-topbar">
        <button className="call-top-icon" type="button" aria-label={t("Minimize call")} onClick={() => { if (call.status === "incoming") setOpened(false); else setMinimized(true); }}><Icon name="minimize" size={24} /></button>
        <span className="call-kind-label">{call.kind === "video" ? t("Video call") : t("Audio call")}</span>
        <span className="call-top-end">
          {withPicture && document.pictureInPictureEnabled && <button className="call-top-icon" type="button" aria-label={t("Show over other apps")} title={t("Show over other apps")} onClick={popOut}><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><rect x="12" y="11.5" width="6.5" height="5.5" rx="1" fill="currentColor" stroke="none" /></svg></button>}
          <button className="call-top-icon" type="button" aria-label={t("Call settings")} aria-expanded={settingsOpen} onClick={() => setSettingsOpen(true)}><Icon name="moreVertical" size={23} /></button>
        </span>
      </header>}
      {full && !presenceHidden && <div className={`call-presence${peerOnline ? " is-online" : " is-offline"}`} role="status" aria-live="polite" aria-atomic="true">
        <span className="presence-indicator" aria-hidden="true" />
        <span>{t(peerOnline ? "This person is online" : "This person is offline")}</span>
      </div>}

      <div onClick={ringing ? () => setOpened(true) : undefined} className={`call-stage${call.kind === "video" ? " video-stage" : " audio-stage"}${remoteStream ? " has-remote-media" : ""}`}>
        {call.kind === "video" && remoteStream
          ? <video ref={remoteVideo} className="remote-video" autoPlay playsInline aria-label={t("{name} video", { name: call.peerName })} />
          : full && <ChatWall id={ownWall ? theme.wallpaper : prefs.wallpaper} themeId={themeId} night={night} viewerId={viewerId} blur={ownWall ? theme.blur : theme.blur || prefs.wallpaperBlur} motion={theme.motion || !ownWall && prefs.wallpaperMotion} step={Math.floor(elapsed / 6)} />}
        {!(call.kind === "video" && remoteStream) && <div className="call-peer-placeholder">
          <Avatar id={call.peerId} initials={initials(call.peerName)} imageUrl={peerPhoto} className="call-peer-avatar" />
          <strong>{call.peerName}</strong>
          {/* A connected call has its time in the pill above; once is enough. */}
          {!(full && call.status === "connected") && <small>{status}</small>}
        </div>}
        {call.kind === "video" && localStream && <video ref={localVideo} className={`local-video${cameraFacing === "user" ? " is-mirrored" : ""}`} autoPlay muted playsInline aria-label={t("Your camera preview")} />}
        {full && call.status === "connected" && <div className="call-duration-pill">{formatDuration(elapsed)}</div>}
      </div>
      <audio ref={remoteAudio} className="call-audio-sink" autoPlay />

      {playbackBlocked && <button className="enable-call-audio" onClick={enablePlayback}>{t("Enable call audio")}</button>}
      {localPreviewBlocked && localStream && <button className="enable-call-audio" onClick={enableLocalPreview}>{t("Enable local camera preview")}</button>}
      {full && error && <div className="call-error" role="alert">{error}</div>}

      {small && <>
        <button className="float-open call-mini-return" type="button" aria-label={t("Return to call")} onClick={() => setMinimized(false)}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></svg></button>
        {withPicture && <span className="float-time">{status}</span>}
        <span className="float-corner" aria-hidden="true" {...floating.corner} />
      </>}
      <div className="call-controls">
        {call.status === "incoming" ? <>
          <ControlButton icon={ringMuted ? "volumeOff" : "volumeUp"} label={ringMuted ? t("Ringing is muted") : t("Mute ringing")} active={ringMuted} disabled={ringMuted} onClick={onMuteRing} />
          <ControlButton icon="callEnd" label={t("Decline call")} danger onClick={onFinish} />
          <ControlButton icon="call" label={t(call.kind === "video" ? "Accept video call" : "Accept voice call")} onClick={accept} />
        </> : <>
          {localStream && <ControlButton icon={muted ? "micOff" : "mic"} label={muted ? t("Unmute microphone") : t("Mute microphone")} active={muted} onClick={onToggleMicrophone} />}
          {full && call.kind === "video" && localStream && <ControlButton icon={cameraEnabled ? "video" : "videoOff"} label={cameraEnabled ? t("Turn camera off") : t("Turn camera on")} active={!cameraEnabled} onClick={onToggleCamera} />}
          {full && call.kind === "video" && localStream && cameraSwitchSupported && <ControlButton icon="flipCamera" label={t("Switch camera")} onClick={() => runSetting(onToggleCameraFacing)} />}
          {full && <ControlButton icon="volumeUp" label={loudSpeaker ? t("Switch to the normal speaker") : t("Switch to the loudspeaker")} active={loudSpeaker} onClick={() => runSetting(onToggleSpeaker)} />}
          <ControlButton icon="callEnd" label={call.status === "outgoing" ? t("Cancel call") : t("End call")} danger onClick={onFinish} />
        </>}
      </div>

      {settingsOpen && <Sheet title={t("Call settings")} onClose={() => setSettingsOpen(false)} className="call-settings-sheet">
        <AudioSetting title={t("Mute call audio")} description={t("You do not hear the other person")} checked={speakerMuted} supported disabled={false} icon="volumeOff" onClick={() => setSpeakerMuted((value) => !value)} />
        <AudioSetting title={t("Noise suppression")} description={t("Reduce background noise from your microphone")} checked={noiseSuppression} supported={audioSettingsSupport.noiseSuppression} disabled={!localStream} icon="noiseSuppression" onClick={() => runSetting(onToggleNoiseSuppression)} />
        <AudioSetting title={t("Audio touch-up")} description={t("Adjust microphone level automatically")} checked={audioTouchUp} supported={audioSettingsSupport.audioTouchUp} disabled={!localStream} icon="touchUp" onClick={() => runSetting(onToggleAudioTouchUp)} />
      </Sheet>}
    </section>
  </div></Skin.Provider>;
}
