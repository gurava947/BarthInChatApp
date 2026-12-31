import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n";
import { useFloating } from "../../hooks/useFloating";
import { useFace } from "../../utils/faces";
import { Avatar } from "../Avatar";
import { Icon } from "../Icon";
import { ChatWall } from "../Chats/ChatWall";
import { Sheet, Skin } from "../Chats/Dialogs";
import { followsApp, themeIdOf } from "../../data/chatThemes";
import { themeById, themeVariables } from "../../theme/themes";
import { setCalling, usePrefs } from "../../utils/prefs";
import type { ChatTheme } from "../../types";
import { useLayer } from "../../utils/layers";
import { ringBack } from "../../utils/callSounds";
import { pictureLimits } from "../../utils/floating";
import { initials } from "../../utils/initials";
import { showCallSwitches, showCallToPhone } from "../../services/callMedia";

type CallOverlayProps = {
  peerOnline: boolean;
  /** The other person is the admin of INChat. */
  peerAdmin: boolean;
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
  /** The line is too weak for a picture: this phone's, or the other one's, has stopped for now. The voice goes on. */
  ownPictureStopped: boolean;
  theirPictureStopped: boolean;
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
  /** An incoming call: whether it is heard now. */
  rings: boolean;
  onToggleRing: () => void;
  onToggleNoiseSuppression: () => Promise<void>;
  onToggleAudioTouchUp: () => Promise<void>;
  onError: (message: string) => void;
};

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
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
  peerAdmin,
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
  ownPictureStopped,
  theirPictureStopped,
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
  rings,
  onToggleRing,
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
  // Made small, a call leaves a strip at the top of the app, over whatever page is open (App.tsx keeps the place for it).
  const strip = minimized && call.status !== "incoming" ? document.getElementById("call-strip") : null;
  const small = Boolean(strip);
  const withPicture = call.kind === "video" && Boolean(remoteStream);
  // A voice call made small is only that strip. A video call is an upright window too, from the first ring on: the other
  // person, or this camera until they are there.
  const pictured = small && call.kind === "video";
  const ownInSmall = pictured && !remoteStream && Boolean(localStream) && cameraEnabled;
  const theirsStopped = withPicture && theirPictureStopped && call.status !== "outgoing";
  /** The buttons of the small window, after a tap on it. */
  const [tools, setTools] = useState(false);
  const prefs = usePrefs();
  const themeId = themeIdOf(theme, prefs.colorTheme);
  // Over a moving picture the glass is dark, so that white words can be read on it.
  const night = darkMode || withPicture || pictured;
  const skin = useMemo(() => themeVariables(themeById(themeId), night) as CSSProperties, [themeId, night]);
  const ownWall = theme.wallpaper !== "none" || !followsApp(theme);
  const floating = useFloating(pictured, { name: "call-picture", ratio: 16 / 9, ...pictureLimits(window.innerWidth), fromWhole: true }, () => setTools((shown) => !shown));
  const full = !small && !ringing;
  /** The window that stays over other apps. While it is open the picture is there and not here as well. */
  const [away, setAway] = useState(false);
  useEffect(() => {
    const follow = () => setAway(Boolean(document.pictureInPictureElement));
    document.addEventListener("enterpictureinpicture", follow);
    document.addEventListener("leavepictureinpicture", follow);
    return () => { document.removeEventListener("enterpictureinpicture", follow); document.removeEventListener("leavepictureinpicture", follow); };
  }, []);
  const canPopOut = call.kind === "video" && Boolean(document.pictureInPictureEnabled) && Boolean(remoteStream || localStream);
  const openOut = async () => { await (remoteVideo.current ?? localVideo.current)?.requestPictureInPicture(); };
  const popOut = () => {
    void (document.pictureInPictureElement ? document.exitPictureInPicture() : openOut()).catch(() => onError(t("This browser could not open the small window.")));
  };
  useEffect(() => {
    if (!tools) return;
    const timer = window.setTimeout(() => setTools(false), 3000);
    return () => window.clearTimeout(timer);
  }, [tools, muted]);
  useEffect(() => { if (!small) setTools(false); }, [small]);
  useLayoutEffect(() => { setCalling(true); return () => setCalling(false); }, []);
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
  // The phone knows about the call, so it goes on while another app is open.
  const buttons = useRef({ onFinish, onToggleMicrophone, onToggleCamera, openOut });
  buttons.current = { onFinish, onToggleMicrophone, onToggleCamera, openOut };
  const talking = call.status === "connected" || call.status === "connecting";
  useEffect(() => {
    if (!talking) return;
    const keepPlaying = () => { for (const media of [remoteAudio.current, remoteVideo.current, localVideo.current]) if (media?.srcObject && media.paused) void media.play().catch(() => undefined); };
    const takeBack = showCallToPhone({ name: call.peerName, picture: peerPhoto ?? "" }, {
      hangUp: () => buttons.current.onFinish(),
      microphone: () => buttons.current.onToggleMicrophone(),
      camera: call.kind === "video" ? () => buttons.current.onToggleCamera() : null,
      keepPlaying,
      smallWindow: call.kind === "video" ? () => void buttons.current.openOut().catch(() => undefined) : null,
    });
    const looked = () => {
      keepPlaying();
      // Back in INChat: the window over other apps is not needed any more.
      if (!document.hidden && document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", looked);
    const sound = remoteAudio.current;
    sound?.addEventListener("pause", keepPlaying);
    return () => { takeBack(); document.removeEventListener("visibilitychange", looked); sound?.removeEventListener("pause", keepPlaying); };
  }, [talking, call.kind, call.peerName, peerPhoto]);
  useEffect(() => { if (talking) showCallSwitches(!muted, call.kind === "video" && cameraEnabled); }, [talking, muted, cameraEnabled, call.kind]);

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
      const picture = remoteVideo.current;
      void picture.play().then(() => {
        // The window over other apps showed this camera while it rang; now the other person is there.
        if (document.pictureInPictureElement && document.pictureInPictureElement === localVideo.current) return picture.requestPictureInPicture();
      }).catch(() => undefined);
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
  const endLabel = call.status === "outgoing" ? t("Cancel call") : t("End call");
  return <Skin.Provider value={skin}>{strip && createPortal(<div className={`call-strip${pictured ? "" : " is-voice"}`}>
    {!pictured && localStream && <button className="call-strip-button" type="button" aria-label={muted ? t("Unmute microphone") : t("Mute microphone")} aria-pressed={muted} onClick={onToggleMicrophone}><Icon name={muted ? "micOff" : "mic"} size={18} /></button>}
    <button className="call-strip-open" type="button" aria-label={`${t("Return to call")}, ${call.peerName}`} onClick={() => setMinimized(false)}><span>{pictured ? t("Tap to return to the call") : call.peerName}</span><small>{status}</small></button>
    {!pictured && <button className="call-strip-button is-end" type="button" aria-label={endLabel} title={endLabel} onClick={onFinish}><Icon name="callEnd" size={18} /></button>}
  </div>, strip)}<div ref={floating.box} className={`call-overlay skin${night ? " theme-dark" : ""}${dialing ? " is-dialing" : ""}${call.kind === "video" ? " video-call-overlay" : ""}${small ? ` is-small${pictured ? " has-picture" : " is-strip"}${ownInSmall ? " shows-own" : ""}${tools ? " has-tools" : ""}${floating.moving ? " is-moving" : ""}` : ""}${ringing ? " is-ringing" : ""}${away ? " is-away" : ""}`} style={{ ...skin, ...floating.style }} {...floating.drag}>
    <section className={`call-window${call.kind === "video" ? " immersive-video-call" : " immersive-audio-call"}`} role={full ? "dialog" : "group"} aria-modal={full ? true : undefined} aria-label={t(call.kind === "video" ? "video call with {name}" : "voice call with {name}", { name: call.peerName })}>
      {full && <header className="call-topbar">
        <button className="call-top-icon" type="button" aria-label={t("Minimize call")} onClick={() => { if (call.status === "incoming") setOpened(false); else setMinimized(true); }}><Icon name="minimize" size={24} /></button>
        <span className="call-kind-label">{call.kind === "video" ? t("Video call") : t("Audio call")}</span>
        <button className="call-top-icon" type="button" aria-label={t("Call settings")} aria-expanded={settingsOpen} onClick={() => setSettingsOpen(true)}><Icon name="moreVertical" size={23} /></button>
      </header>}
      {full && !presenceHidden && <div className={`call-presence${peerOnline ? " is-online" : " is-offline"}`} role="status" aria-live="polite" aria-atomic="true">
        <span className="presence-indicator" aria-hidden="true" />
        <span>{t(peerOnline ? "This person is online" : "This person is offline")}</span>
      </div>}

      <div onClick={ringing ? () => setOpened(true) : undefined} className={`call-stage${call.kind === "video" ? " video-stage" : " audio-stage"}${remoteStream ? " has-remote-media" : ""}`}>
        {call.kind === "video" && remoteStream
          ? <video ref={remoteVideo} className={`remote-video${theirsStopped ? " is-stopped" : ""}`} autoPlay playsInline aria-label={t("{name} video", { name: call.peerName })} />
          : full && <ChatWall id={ownWall ? theme.wallpaper : prefs.wallpaper} themeId={themeId} night={night} viewerId={viewerId} blur={ownWall ? theme.blur : theme.blur || prefs.wallpaperBlur} motion={theme.motion || !ownWall && prefs.wallpaperMotion} step={Math.floor(elapsed / 6)} />}
        {(!withPicture || theirsStopped) && !ownInSmall && <div className="call-peer-placeholder">
          <Avatar id={call.peerId} initials={initials(call.peerName)} imageUrl={peerPhoto} className="call-peer-avatar" />
          <strong>{call.peerName}{peerAdmin && <em className="admin-mark">{t("Admin")}</em>}</strong>
          {/* A connected call has its time in the pill above; once is enough. */}
          {theirsStopped ? <small>{t("Their video is paused. You can still talk.")}</small> : !(full && call.status === "connected") && <small>{status}</small>}
        </div>}
        {call.kind === "video" && localStream && <video ref={localVideo} className={`local-video${cameraFacing === "user" ? " is-mirrored" : ""}`} autoPlay muted playsInline aria-label={t("Your camera preview")} />}
        {full && call.status === "connected" && <div className="call-duration-pill">{formatDuration(elapsed)}</div>}
        {full && ownPictureStopped && <div className="call-duration-pill is-note" role="status">{t("Weak signal: only your voice is sent for now")}</div>}
      </div>
      <audio ref={remoteAudio} className="call-audio-sink" autoPlay />

      {playbackBlocked && <button className="enable-call-audio" onClick={enablePlayback}>{t("Enable call audio")}</button>}
      {localPreviewBlocked && localStream && <button className="enable-call-audio" onClick={enableLocalPreview}>{t("Enable local camera preview")}</button>}
      {full && error && <div className="call-error" role="alert">{error}</div>}

      {pictured && <>
        <span className="float-veil" aria-hidden="true" />
        <button className="float-tool is-whole" type="button" aria-label={t("Return to call")} title={t("Return to call")} onClick={() => setMinimized(false)}><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg></button>
        {canPopOut && <button className="float-tool is-out" type="button" aria-label={t("Show over other apps")} title={t("Show over other apps")} onClick={popOut}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5" /><rect x="12" y="11.5" width="6.5" height="5.5" rx="1" fill="currentColor" stroke="none" /></svg></button>}
      </>}
      {pictured && <span className="float-corner" aria-hidden="true" {...floating.corner} />}
      <div className="call-controls">
        {call.status === "incoming" ? <>
          <ControlButton icon={rings ? "volumeUp" : "volumeOff"} label={rings ? t("Mute ringing") : t("Turn ringing on")} active={!rings} onClick={onToggleRing} />
          <ControlButton icon="callEnd" label={t("Decline call")} danger onClick={onFinish} />
          <ControlButton icon="call" label={t(call.kind === "video" ? "Accept video call" : "Accept voice call")} onClick={accept} />
        </> : <>
          {localStream && <ControlButton icon={muted ? "micOff" : "mic"} label={muted ? t("Unmute microphone") : t("Mute microphone")} active={muted} onClick={onToggleMicrophone} />}
          {full && call.kind === "video" && localStream && <ControlButton icon={cameraEnabled ? "video" : "videoOff"} label={cameraEnabled ? t("Turn camera off") : t("Turn camera on")} active={!cameraEnabled} onClick={onToggleCamera} />}
          {full && call.kind === "video" && localStream && cameraSwitchSupported && <ControlButton icon="flipCamera" label={t("Switch camera")} onClick={() => runSetting(onToggleCameraFacing)} />}
          {full && <ControlButton icon="volumeUp" label={loudSpeaker ? t("Switch to the normal speaker") : t("Switch to the loudspeaker")} active={loudSpeaker} onClick={() => runSetting(onToggleSpeaker)} />}
          <ControlButton icon="callEnd" label={endLabel} danger onClick={onFinish} />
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
