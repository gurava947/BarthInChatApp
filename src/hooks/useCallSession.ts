import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import { keepPresent, openLive, type LiveConnection } from "../services/live";
import { api } from "../services/api";
import { isSupabaseChatMode } from "../services/chatBackend";
import type { User } from "../types";
import { ringsHere } from "../utils/ringHere";
import { afterStartup } from "../services/startup";
import { getPrefs } from "../utils/prefs";
import { isSlow } from "../utils/frames";
import { askForClearSound, lookAfterCall, preferSturdyAudio } from "../services/callQuality";
import { ladder, mobileRung, savingRung } from "../services/callLadder";
import { keepChoice, lastChoice, routesOf, type Routes } from "../utils/speaker";

/** Settings › Calls › Use less data: always, or on mobile data and slow or data-saving connections. */
export function savingCallData() {
  const choice = getPrefs().callData;
  if (choice !== "mobile") return choice === "always";
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection;
  return Boolean(link && (link.saveData || link.type === "cellular" || /(^|-)(2g|3g)$/.test(link.effectiveType ?? "")));
}
const lowVideo: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 15 } };
const lowBits = { video: 300_000, audio: 24_000 };
/** The best picture and sound this call may use now: full HD only on Wi-Fi (or a cable) and on a phone that keeps up. */
export function topRung() {
  if (savingCallData()) return savingRung;
  const type = (navigator as Navigator & { connection?: { type?: string } }).connection?.type;
  // Computers do not tell what they are connected to; phones that do not tell might be on mobile data.
  const wifi = type ? type === "wifi" || type === "ethernet" : !/android|iphone|ipad|mobile/i.test(navigator.userAgent);
  return wifi && !weakPhone() ? ladder.length - 1 : mobileRung;
}
const weakPhone = () => isSlow() || (navigator.hardwareConcurrency ?? 8) <= 4;
/** The camera is opened at a size the phone can carry; what is sent from it follows the connection (services/callQuality.ts). */
function cameraWish(): MediaTrackConstraints {
  if (savingCallData()) return lowVideo;
  const light = weakPhone();
  return { facingMode: "user", width: { ideal: light ? 640 : 1280 }, height: { ideal: light ? 480 : 720 }, frameRate: { ideal: 30, max: 30 } };
}
/** Tells the other side, in the description sent to it, how to send its sound, and to send less when data is being saved. */
export function askForLess(description: RTCSessionDescriptionInit | undefined) {
  if (!description?.sdp) return description;
  if (!savingCallData()) return { ...description, sdp: askForClearSound(description.sdp, 96_000) };
  const sections = askForClearSound(description.sdp, lowBits.audio).split(/(?=\r?\nm=)/);
  const sdp = sections.map((section) => {
    if (/^\r?\nm=video/.test(section) && !/\r?\nb=AS:/.test(section)) return section.replace(/(\r?\nc=[^\r\n]*)/, `$1\r\nb=AS:${lowBits.video / 1000}`);
    return section;
  }).join("");
  return { ...description, sdp };
}

// STUN lets two browsers on different networks find a direct path to each other.
const iceServers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];

// Strict mobile or office networks also need a TURN relay. The server's own is asked for before a call; its password
// expires, so none is built into the page. Without it, or when it cannot be reached, the list above is all there is.
let serverIce = { servers: [] as RTCIceServer[], until: 0 };
let serverIceRequest: Promise<void> | null = null;
/** `early`: asked for ahead of any call, which can wait until the screen has its data. */
function loadServerIce(early = false) {
  if (early) { void afterStartup().then(() => loadServerIce()); return; }
  if (serverIce.until - Date.now() > 30 * 60_000) return;
  serverIceRequest ??= api.turn()
    .then(({ iceServers: servers, ttl }) => { serverIce = { servers, until: Date.now() + (ttl > 0 ? ttl * 1000 : 60 * 60_000) }; })
    .catch(() => { /* the built-in servers stay */ })
    .finally(() => { serverIceRequest = null; });
}
const iceServersNow = () => (serverIce.until > Date.now() ? [...iceServers, ...serverIce.servers] : iceServers);

/** A path that no longer fits (it came late, after the two found a new one) is left out; the call goes on. */
const addPath = (connection: RTCPeerConnection, candidate: RTCIceCandidateInit) => connection.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);

/** Tells this page apart from this account's other devices. */
const thisDevice = Math.random().toString(36).slice(2);

type CallKind = "voice" | "video";
type CallStatus = "incoming" | "outgoing" | "connecting" | "connected";
type CallView = {
  id: string;
  peerId: string;
  peerName: string;
  kind: CallKind;
  direction: "incoming" | "outgoing";
  status: CallStatus;
  /** When the two were first connected. The call screen counts from it by itself, so the app is not drawn again each second. */
  connectedAt: number | null;
};
type CallSignal = {
  callId: string;
  fromUserId: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  /** Both of the above, sealed for this person. */
  sealed?: { algorithm: string; ciphertext: string; session_id: string };
};

function mediaError(error: unknown) {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return t("Allow microphone and camera access in your browser to make this call.");
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return t("No microphone or camera was found for this call.");
  }
  return error instanceof Error ? error.message : t("Could not start the call.");
}

function audioTrackConstraints(noiseSuppression: boolean, audioTouchUp: boolean, support: { noiseSuppression: boolean; audioTouchUp: boolean }): MediaTrackConstraints {
  return {
    echoCancellation: true,
    ...(support.noiseSuppression ? { noiseSuppression } : {}),
    ...(support.audioTouchUp ? { autoGainControl: audioTouchUp } : {}),
  };
}

export function useCallSession(user: User | null, onHistoryChanged: () => void, onProblem: (message: string) => void) {
  const [activeCall, setActiveCall] = useState<CallView | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<"user" | "environment">("user");
  const [cameraCount, setCameraCount] = useState(0);
  const flippingRef = useRef(false);
  const [noiseSuppression, setNoiseSuppression] = useState(true);
  const [audioTouchUp, setAudioTouchUp] = useState(true);
  const [callError, setCallError] = useState("");
  const audioSettingsSupport = useMemo(() => {
    const supported = navigator.mediaDevices?.getSupportedConstraints?.();
    return {
      noiseSuppression: Boolean(supported?.noiseSuppression),
      audioTouchUp: Boolean(supported?.autoGainControl),
    };
  }, []);
  const socketRef = useRef<LiveConnection | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const activeCallRef = useRef<CallView | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const startingRef = useRef(false);
  const acceptingRef = useRef(false);
  const connectedAtRef = useRef<number | null>(null);
  const connectionTimerRef = useRef<number | null>(null);
  const [routes, setRoutes] = useState<Routes | null>(null);
  const [loud, setLoud] = useState(true);
  const routingRef = useRef(false);
  /** Stops looking after the quality of the call. */
  const careRef = useRef<(() => void) | null>(null);
  /** Stops waiting for the internet to come back. */
  const onlineRef = useRef<(() => void) | null>(null);

  const updateCall = useCallback((update: Partial<CallView>) => {
    const current = activeCallRef.current;
    if (!current) return;
    const next = { ...current, ...update };
    activeCallRef.current = next;
    setActiveCall(next);
  }, []);
  const reportFailure = useCallback((error: unknown) => {
    const message = mediaError(error);
    setCallError(message);
    onProblem(message);
  }, [onProblem]);

  const releaseMedia = useCallback(() => {
    if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current);
    connectionTimerRef.current = null;
    careRef.current?.();
    careRef.current = null;
    onlineRef.current?.();
    onlineRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    connectedAtRef.current = null;
    activeCallRef.current = null;
    setActiveCall(null);
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraEnabled(true);
    setCameraCount(0);
    setCameraFacing("user");
    setRoutes(null);
    setLoud(true);
    keepPresent(false);
  }, []);

  const emitWithAck = useCallback(<T,>(event: string, payload: object) => new Promise<T>((resolve, reject) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      reject(new Error(t("The call dropped because the connection was lost.")));
      return;
    }
    socket.emit(event, payload, (response: T & { error?: string }) => {
      if (response?.error) reject(new Error(response.error));
      else resolve(response);
    });
  }), []);

  const waitForSocket = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket) throw new Error(t("The call service is not ready yet."));
    if (socket.connected) return;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error(t("Could not connect to the call service."))), 15_000);
      socket.once("connect", () => {
        window.clearTimeout(timeout);
        resolve();
      });
      socket.once("connect_error", () => {
        window.clearTimeout(timeout);
        reject(new Error(t("Could not connect to the call service.")));
      });
    });
  }, []);

  const sendSignal = useCallback(async (callId: string, toUserId: string, signal: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
    const plain = { ...signal, description: askForLess(signal.description) };
    // It holds the keys of the call, so in an encrypted chat only the other person may read it.
    const sealed = await api.sealSignal(toUserId, callId, plain);
    return new Promise<void>((resolve, reject) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      reject(new Error(t("The call dropped because the connection was lost.")));
      return;
    }
    socket.emit("call:signal", { callId, toUserId, ...(sealed ? { sealed } : plain) }, (response: { error?: string }) => {
      if (response?.error) reject(new Error(response.error));
      else resolve();
    });
    });
  }, []);

  const createPeer = useCallback((callId: string, peerId: string, stream: MediaStream) => {
    const connection = new RTCPeerConnection({ iceServers: iceServersNow(), bundlePolicy: "max-bundle", iceCandidatePoolSize: 2 });
    peerRef.current = connection;
    stream.getTracks().forEach((track) => {
      // Tells the encoder what matters: words for the sound, movement for the picture.
      if ("contentHint" in track) track.contentHint = track.kind === "audio" ? "speech" : "motion";
      connection.addTrack(track, stream);
    });
    preferSturdyAudio(connection);
    connection.onicecandidate = (event) => {
      if (!event.candidate) return;
      const candidate = event.candidate.toJSON();
      // One path that could not be told to the other side does not end the call: it is tried again, and there are others.
      const tell = (tries: number) => void sendSignal(callId, peerId, { candidate }).catch(() => {
        if (tries > 0 && peerRef.current === connection) window.setTimeout(() => tell(tries - 1), 1200);
      });
      tell(4);
    };
    connection.ontrack = (event) => {
      const streamFromTrack = event.streams[0] ?? new MediaStream([event.track]);
      remoteStreamRef.current = streamFromTrack;
      setRemoteStream(streamFromTrack);
    };
    let restarts = 0;
    /** Looks for another way to the other person while the call goes on. The one who called asks, so the two never ask at once. */
    const findNewPath = () => {
      if (peerRef.current !== connection || connection.connectionState === "connected" || !["stable", "have-local-offer"].includes(connection.signalingState)) return;
      if (activeCallRef.current?.direction !== "outgoing" || restarts >= 8) return;
      restarts += 1;
      // The relay's password lasts an hour: a long call takes a new one with it to the new path.
      loadServerIce();
      try { connection.setConfiguration({ ...connection.getConfiguration(), iceServers: iceServersNow() }); } catch { /* the old list stays */ }
      void connection.createOffer({ iceRestart: true })
        .then((offer) => connection.setLocalDescription(offer))
        .then(() => sendSignal(callId, peerId, { description: connection.localDescription?.toJSON() }))
        .catch(() => undefined)
        .finally(() => window.setTimeout(findNewPath, 5000));
    };
    connection.onconnectionstatechange = () => {
      if (peerRef.current !== connection) return;
      if (connection.connectionState === "connected") {
        if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current);
        connectionTimerRef.current = null;
        restarts = 0;
        connectedAtRef.current ??= Date.now();
        careRef.current ??= lookAfterCall(connection, topRung);
        updateCall({ status: "connected", connectedAt: connectedAtRef.current });
      } else if (connection.connectionState === "disconnected" || connection.connectionState === "failed") {
        if (connectedAtRef.current !== null) updateCall({ status: "connecting" });
        // A short gap (a lift, a change from Wi-Fi to mobile data) mends itself or with a new path; only a long one ends the call.
        const failed = connection.connectionState === "failed";
        window.setTimeout(findNewPath, failed ? 0 : 1500);
        // The same function each time, so a call that drops again and again still waits with one listener.
        window.addEventListener("online", findNewPath, { once: true });
        onlineRef.current = () => window.removeEventListener("online", findNewPath);
        if (connectionTimerRef.current === null) connectionTimerRef.current = window.setTimeout(() => {
          connectionTimerRef.current = null;
          if (peerRef.current !== connection || connection.connectionState === "connected") return;
          reportFailure(new Error(t("The call dropped. Check your internet and call again.")));
          socketRef.current?.emit("call:end", { callId, status: "failed" });
          releaseMedia();
          onHistoryChanged();
        }, 45_000);
      }
    };
    return connection;
  }, [onHistoryChanged, releaseMedia, reportFailure, sendSignal, updateCall]);

  const finishCall = useCallback((status?: "failed") => {
    const call = activeCallRef.current;
    if (!call) return;
    const socket = socketRef.current;
    if (call.direction === "incoming" && call.status === "incoming") {
      socket?.emit("call:decline", { callId: call.id });
    } else {
      socket?.emit("call:end", { callId: call.id, status });
    }
    releaseMedia();
    onHistoryChanged();
  }, [onHistoryChanged, releaseMedia]);

  useEffect(() => {
    if (!user || isSupabaseChatMode) return;
    loadServerIce(true);
    const socket = openLive(user.id);
    socketRef.current = socket;

    socket.on("call:incoming", (event: { callId: string; callerId: string; callerName: string; kind: CallKind }) => {
      // A page that starts listening again is sent the ringing call again; it is already showing it.
      if (activeCallRef.current?.id === event.callId) return;
      // This device was told not to ring; the person's other devices still do.
      if (!ringsHere()) return;
      if (activeCallRef.current) {
        socket.emit("call:decline", { callId: event.callId, missed: true });
        return;
      }
      // Asked for while it rings, so that the relay is known when the call is taken.
      loadServerIce();
      setCallError("");
      const next: CallView = {
        id: event.callId,
        peerId: event.callerId,
        peerName: event.callerName,
        kind: event.kind,
        direction: "incoming",
        status: "incoming",
        connectedAt: null,
      };
      activeCallRef.current = next;
      setActiveCall(next);
    });

    socket.on("call:accepted", async (event: { callId: string }) => {
      const call = activeCallRef.current;
      if (!call || call.id !== event.callId || call.direction !== "outgoing") return;
      try {
        updateCall({ status: "connecting" });
        const connection = peerRef.current;
        if (!connection) throw new Error(t("The call media connection is not ready."));
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        await sendSignal(call.id, call.peerId, { description: connection.localDescription?.toJSON() });
      } catch (error) {
        if (activeCallRef.current?.id !== call.id) return;
        reportFailure(error);
        socket.emit("call:end", { callId: call.id, status: "failed" });
        releaseMedia();
        onHistoryChanged();
      }
    });

    socket.on("call:signal", async (given: CallSignal) => {
      const call = activeCallRef.current;
      const connection = peerRef.current;
      if (!call || call.id !== given.callId || !connection) return;
      try {
        const event = { callId: given.callId, ...await api.openSignal(call.peerId, call.id, given) } as CallSignal;
        if (event.description) {
          await connection.setRemoteDescription(new RTCSessionDescription(event.description));
          const waiting = pendingCandidatesRef.current;
          pendingCandidatesRef.current = [];
          for (const candidate of waiting) await addPath(connection, candidate);
          if (event.description.type === "offer") {
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            await sendSignal(call.id, call.peerId, { description: connection.localDescription?.toJSON() });
          }
        }
        if (event.candidate) {
          if (connection.remoteDescription) await addPath(connection, event.candidate);
          else pendingCandidatesRef.current.push(event.candidate);
        }
      } catch (error) {
        // Once the two have talked, a late or crossed message about the path is no reason to hang up.
        if (activeCallRef.current?.id !== call.id || connectedAtRef.current !== null) return;
        reportFailure(error);
        socket.emit("call:end", { callId: call.id, status: "failed" });
        releaseMedia();
        onHistoryChanged();
      }
    });

    // Answered on another of this person's devices: stop ringing here.
    socket.on("call:answered", (event: { callId: string; device?: string }) => {
      const call = activeCallRef.current;
      if (!call || call.id !== event.callId || event.device === thisDevice || call.direction !== "incoming" || call.status !== "incoming") return;
      releaseMedia();
      onHistoryChanged();
    });

    socket.on("call:ended", (event: { callId: string; status: string }) => {
      const call = activeCallRef.current;
      if (call?.id !== event.callId) return;
      releaseMedia();
      // Only the caller was waiting for an answer; to the other side a call that stops has simply ended.
      if (event.status === "missed" && call.direction === "outgoing") onProblem(t("No answer. This call was saved as missed."));
      else if (event.status === "declined") onProblem(t("Call declined."));
      else if (event.status === "failed") onProblem(t("The call could not connect. Check the internet on both phones and try again."));
      else onProblem(t("Call ended."));
      onHistoryChanged();
    });

    return () => {
      const call = activeCallRef.current;
      if (call) socket.emit("call:end", { callId: call.id, status: "failed" });
      socket.close();
      if (socketRef.current === socket) socketRef.current = null;
      releaseMedia();
    };
  }, [user, onHistoryChanged, onProblem, releaseMedia, reportFailure, sendSignal, updateCall]);

  // Device labels and the full camera list are only available once access has been granted.
  const detectCameras = useCallback(async (stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    setCameraFacing(track.getSettings().facingMode === "environment" ? "environment" : "user");
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    setCameraCount(devices.filter((device) => device.kind === "videoinput").length);
  }, []);

  const startCall = useCallback(async (recipientId: string, peerName: string, kind: CallKind) => {
    if (activeCallRef.current || startingRef.current) throw new Error(t("Finish the current call before starting another."));
    startingRef.current = true;
    let callId: string | null = null;
    loadServerIce();
    try {
      await waitForSocket();
      setCallError("");
      const result = await emitWithAck<{ callId: string; status: "ringing" }>("call:start", { recipientId, kind });
      callId = result.callId;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(t("Microphone and camera access is unavailable in this browser."));
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioTrackConstraints(noiseSuppression, audioTouchUp, audioSettingsSupport),
        video: kind === "video" && cameraWish(),
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(kind === "video");
      void detectCameras(stream);
      const call: CallView = {
        id: result.callId,
        peerId: recipientId,
        peerName,
        kind,
        direction: "outgoing",
        status: "outgoing",
        connectedAt: null,
      };
      activeCallRef.current = call;
      setActiveCall(call);
      createPeer(call.id, call.peerId, stream);
      await emitWithAck<{ ready: boolean }>("call:ready", { callId: call.id });
      onHistoryChanged();
    } catch (error) {
      if (callId) socketRef.current?.emit("call:end", { callId, status: "failed" });
      releaseMedia();
      throw error;
    } finally {
      startingRef.current = false;
    }
  }, [audioSettingsSupport, audioTouchUp, createPeer, detectCameras, emitWithAck, noiseSuppression, onHistoryChanged, onProblem, releaseMedia, waitForSocket]);

  const acceptCall = useCallback(async () => {
    const call = activeCallRef.current;
    if (!call || call.direction !== "incoming" || acceptingRef.current) {
      throw new Error(t("This incoming call is no longer available."));
    }
    acceptingRef.current = true;
    setCallError("");
    loadServerIce();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(t("Microphone and camera access is unavailable in this browser."));
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioTrackConstraints(noiseSuppression, audioTouchUp, audioSettingsSupport),
        video: call.kind === "video" && cameraWish(),
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(call.kind === "video");
      void detectCameras(stream);
      createPeer(call.id, call.peerId, stream);
      updateCall({ status: "connecting" });
      await emitWithAck<{ accepted: boolean }>("call:accept", { callId: call.id, device: thisDevice });
      onHistoryChanged();
    } catch (error) {
      socketRef.current?.emit("call:decline", { callId: call.id, missed: true });
      releaseMedia();
      throw new Error(mediaError(error));
    } finally {
      acceptingRef.current = false;
    }
  }, [audioSettingsSupport, audioTouchUp, createPeer, detectCameras, emitWithAck, noiseSuppression, onHistoryChanged, releaseMedia, updateCall]);

  const toggleMicrophone = useCallback(() => {
    const nextMuted = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !nextMuted; });
    setMuted(nextMuted);
  }, [muted]);

  const toggleCamera = useCallback(() => {
    const nextEnabled = !cameraEnabled;
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = nextEnabled; });
    setCameraEnabled(nextEnabled);
  }, [cameraEnabled]);

  // Phones cannot switch lenses on a live track, so open the other camera and swap it into the call.
  const toggleCameraFacing = useCallback(async () => {
    const stream = localStreamRef.current;
    const oldTrack = stream?.getVideoTracks()[0];
    if (!stream || !oldTrack) throw new Error(t("Camera switching is unavailable for this call."));
    if (flippingRef.current) return;
    flippingRef.current = true;
    const oldId = oldTrack.getSettings().deviceId;
    const nextFacing = cameraFacing === "user" ? "environment" : "user";
    try {
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
      if (cameras.length < 2) throw new Error(t("This device has only one camera."));
      const nextCamera = cameras[(cameras.findIndex((camera) => camera.deviceId === oldId) + 1) % cameras.length];
      // Many phones refuse to open a second camera while the first is running.
      oldTrack.stop();
      const open = async (video: MediaTrackConstraints) => (await navigator.mediaDevices.getUserMedia({ video })).getVideoTracks()[0];
      let track: MediaStreamTrack;
      let failed = false;
      try {
        track = await open({ ...cameraWish(), facingMode: { exact: nextFacing } });
      } catch {
        try {
          track = await open({ ...cameraWish(), facingMode: undefined, deviceId: { exact: nextCamera.deviceId } });
        } catch {
          failed = true;
          track = await open(oldId ? { deviceId: { exact: oldId } } : {});
        }
      }
      if (localStreamRef.current !== stream) {
        track.stop();
        return;
      }
      track.enabled = oldTrack.enabled;
      await peerRef.current?.getSenders().find((sender) => sender.track?.kind === "video")?.replaceTrack(track);
      const nextStream = new MediaStream([...stream.getAudioTracks(), track]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      if (failed) throw new Error(t("The other camera could not be opened."));
      setCameraFacing(nextFacing);
    } finally {
      flippingRef.current = false;
    }
  }, [cameraFacing]);

  /** Sends the sound to the loudspeaker or to the normal one. True once it is done; nothing is done while a switch is going on. */
  const routeTo = useCallback(async (nextLoud: boolean, given: Routes | null = routes) => {
    if (!given) throw new Error(t("This browser cannot switch the speaker. Use the volume keys, or connect a headset."));
    if (routingRef.current) return false;
    routingRef.current = true;
    try {
      // The other way, the call screen moves the sound by itself (CallOverlay, setSinkId).
      if (given.by === "input") {
        const peer = peerRef.current;
        const oldTrack = localStreamRef.current?.getAudioTracks()[0];
        if (!oldTrack) return false;
        // Android moves the sound with the microphone that is opened. The one that runs is let go only once the new one is
        // being sent, so a speaker that cannot be opened leaves the call as it was, and still heard.
        const failed = () => { throw new Error(t("The speaker could not be switched.")); };
        const media = await navigator.mediaDevices.getUserMedia({
          audio: { ...audioTrackConstraints(noiseSuppression, audioTouchUp, audioSettingsSupport), deviceId: { exact: nextLoud ? given.loud : given.normal } },
        }).catch(failed);
        const track = media.getAudioTracks()[0];
        if (peerRef.current !== peer) { track.stop(); return false; }
        track.enabled = oldTrack.enabled;
        if ("contentHint" in track) track.contentHint = "speech";
        await peer?.getSenders().find((sender) => sender.track?.kind === "audio")?.replaceTrack(track).catch(() => { track.stop(); failed(); });
        if (peerRef.current !== peer) { track.stop(); return false; }
        // Muted or unmuted while this was going on.
        track.enabled = oldTrack.enabled;
        oldTrack.stop();
        const nextStream = new MediaStream([track, ...localStreamRef.current?.getVideoTracks() ?? []]);
        localStreamRef.current = nextStream;
        setLocalStream(nextStream);
      }
      setLoud(nextLoud);
      return true;
    } finally {
      routingRef.current = false;
    }
  }, [audioSettingsSupport, audioTouchUp, noiseSuppression, routes]);
  const toggleSpeaker = useCallback(async () => {
    const kind = activeCallRef.current?.kind;
    // A press that switched nothing is not remembered.
    if (await routeTo(!loud) && kind) keepChoice(kind, !loud);
  }, [loud, routeTo]);
  // Which speakers there are is known once the microphone is open, and changes when a headset comes or goes.
  const microphoneOpen = Boolean(localStream);
  useEffect(() => {
    if (!microphoneOpen) return;
    keepPresent(true);
    let over = false;
    const look = async (first: boolean) => {
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (over) return;
      const found = routesOf(devices, typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype);
      setRoutes(found);
      const kind = activeCallRef.current?.kind;
      if (first && found && kind && lastChoice(kind) === false) await routeTo(false, found).catch(() => undefined);
    };
    void look(true);
    const changed = () => void look(false);
    navigator.mediaDevices.addEventListener?.("devicechange", changed);
    return () => { over = true; navigator.mediaDevices.removeEventListener?.("devicechange", changed); };
  }, [microphoneOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closing the page hangs up at once; anything shorter than that does not end a call (server/calls.mjs).
  const inCall = Boolean(activeCall);
  useEffect(() => {
    if (!inCall) return;
    const leave = (event: PageTransitionEvent) => {
      const call = activeCallRef.current;
      if (call && !event.persisted && !(call.direction === "incoming" && call.status === "incoming")) socketRef.current?.emit("call:end", { callId: call.id });
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [inCall]);

  const toggleNoiseSuppression = useCallback(async () => {
    if (!audioSettingsSupport.noiseSuppression) throw new Error(t("Noise suppression is not supported by this browser."));
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) throw new Error(t("Join a call before changing audio processing."));
    const enabled = !noiseSuppression;
    await track.applyConstraints({ noiseSuppression: enabled });
    setNoiseSuppression(enabled);
  }, [audioSettingsSupport.noiseSuppression, noiseSuppression]);

  const toggleAudioTouchUp = useCallback(async () => {
    if (!audioSettingsSupport.audioTouchUp) throw new Error(t("Audio touch-up is not supported by this browser."));
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) throw new Error(t("Join a call before changing audio processing."));
    const enabled = !audioTouchUp;
    await track.applyConstraints({ autoGainControl: enabled });
    setAudioTouchUp(enabled);
  }, [audioSettingsSupport.audioTouchUp, audioTouchUp]);

  return {
    activeCall,
    localStream,
    remoteStream,
    muted,
    cameraEnabled,
    cameraSwitchSupported: cameraCount > 1,
    cameraFacing,
    noiseSuppression,
    audioTouchUp,
    audioSettingsSupport,
    callError,
    startCall,
    acceptCall,
    finishCall,
    toggleMicrophone,
    toggleCamera,
    toggleCameraFacing,
    loudSpeaker: loud,
    sinkId: routes?.by === "output" ? (loud ? routes.loud : routes.normal) : "",
    toggleSpeaker,
    toggleNoiseSuppression,
    toggleAudioTouchUp,
  };
}
