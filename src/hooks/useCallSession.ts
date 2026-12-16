import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openLive, type LiveConnection } from "../services/live";
import { api } from "../services/api";
import { isSupabaseChatMode } from "../services/chatBackend";
import type { User } from "../types";
import { ringsHere } from "../utils/ringHere";
import { afterStartup } from "../services/startup";
import { getPrefs } from "../utils/prefs";

/** Settings › Calls › Use less data: always, or on mobile data and slow or data-saving connections. */
export function savingCallData() {
  const choice = getPrefs().callData;
  if (choice !== "mobile") return choice === "always";
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string; effectiveType?: string } }).connection;
  return Boolean(link && (link.saveData || link.type === "cellular" || /(^|-)(2g|3g)$/.test(link.effectiveType ?? "")));
}
const lowVideo: MediaTrackConstraints = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 15 } };
const lowBits = { video: 300_000, audio: 24_000 };
/** Caps what this device sends. */
async function limitSending(connection: RTCPeerConnection) {
  if (!savingCallData()) return;
  await Promise.all(connection.getSenders().map(async (sender) => {
    const kind = sender.track?.kind as "audio" | "video" | undefined;
    if (!kind) return;
    try {
      const parameters = sender.getParameters();
      if (!parameters.encodings?.length) return;
      parameters.encodings = parameters.encodings.map((encoding) => ({ ...encoding, maxBitrate: lowBits[kind] }));
      await sender.setParameters(parameters);
    } catch { /* this browser keeps its own rate */ }
  }));
}
/** Asks the other side to send less, in the description sent to it. */
export function askForLess(description: RTCSessionDescriptionInit | undefined) {
  if (!description?.sdp || !savingCallData()) return description;
  const sections = description.sdp.split(/(?=\r?\nm=)/);
  const sdp = sections.map((section) => {
    if (/^\r?\nm=video/.test(section) && !/\r?\nb=AS:/.test(section)) return section.replace(/(\r?\nc=[^\r\n]*)/, `$1\r\nb=AS:${lowBits.video / 1000}`);
    if (/^\r?\nm=audio/.test(section)) {
      const opus = /a=rtpmap:(\d+) opus\//i.exec(section)?.[1];
      if (opus) return section.replace(new RegExp(`(a=fmtp:${opus} [^\\r\\n]*)`), (line) => /maxaveragebitrate/.test(line) ? line : `${line};maxaveragebitrate=${lowBits.audio}`);
    }
    return section;
  }).join("");
  return { ...description, sdp };
}

// STUN lets two browsers on different networks find a direct path to each other. Strict mobile or office
// networks also need a TURN relay, which can be set with VITE_TURN_URL / _USERNAME / _CREDENTIAL.
const iceServers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
const turnUrls = import.meta.env.VITE_TURN_URL?.split(",").map((url) => url.trim()).filter(Boolean) ?? [];
if (turnUrls.length) {
  iceServers.push({ urls: turnUrls, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL });
}

// A relay run by this server (TURN, with passwords that expire) is asked for before a call. Without one, or when it
// cannot be reached, the list above is all there is.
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
  elapsedSeconds: number;
};
type CallSignal = {
  callId: string;
  fromUserId: string;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

function mediaError(error: unknown) {
  if (error instanceof DOMException && error.name === "NotAllowedError") {
    return "Allow microphone and camera access in your browser to make this call.";
  }
  if (error instanceof DOMException && error.name === "NotFoundError") {
    return "No microphone or camera was found for this call.";
  }
  return error instanceof Error ? error.message : "Could not start the call.";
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
  }, []);

  const emitWithAck = useCallback(<T,>(event: string, payload: object) => new Promise<T>((resolve, reject) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      reject(new Error("The call dropped because the connection was lost."));
      return;
    }
    socket.emit(event, payload, (response: T & { error?: string }) => {
      if (response?.error) reject(new Error(response.error));
      else resolve(response);
    });
  }), []);

  const waitForSocket = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket) throw new Error("The call service is not ready yet.");
    if (socket.connected) return;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("Could not connect to the call service.")), 15_000);
      socket.once("connect", () => {
        window.clearTimeout(timeout);
        resolve();
      });
      socket.once("connect_error", () => {
        window.clearTimeout(timeout);
        reject(new Error("Could not connect to the call service."));
      });
    });
  }, []);

  const sendSignal = useCallback((callId: string, toUserId: string, signal: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => new Promise<void>((resolve, reject) => {
    const socket = socketRef.current;
    if (!socket?.connected) {
      reject(new Error("The call dropped because the connection was lost."));
      return;
    }
    socket.emit("call:signal", { callId, toUserId, ...signal, description: askForLess(signal.description) }, (response: { error?: string }) => {
      if (response?.error) reject(new Error(response.error));
      else resolve();
    });
  }), []);

  const createPeer = useCallback((callId: string, peerId: string, stream: MediaStream) => {
    const connection = new RTCPeerConnection({ iceServers: iceServersNow() });
    peerRef.current = connection;
    stream.getTracks().forEach((track) => connection.addTrack(track, stream));
    connection.onicecandidate = (event) => {
      if (!event.candidate) return;
      void sendSignal(callId, peerId, { candidate: event.candidate.toJSON() }).catch((error: unknown) => {
        // That call is over: its late answers must not disturb the next one.
        if (peerRef.current !== connection) return;
        reportFailure(error);
        socketRef.current?.emit("call:end", { callId, status: "failed" });
        releaseMedia();
        onHistoryChanged();
      });
    };
    connection.ontrack = (event) => {
      const streamFromTrack = event.streams[0] ?? new MediaStream([event.track]);
      remoteStreamRef.current = streamFromTrack;
      setRemoteStream(streamFromTrack);
    };
    connection.onconnectionstatechange = () => {
      if (peerRef.current !== connection) return;
      if (connection.connectionState === "connected") {
        if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current);
        connectionTimerRef.current = null;
        if (connectedAtRef.current === null) connectedAtRef.current = Date.now();
        void limitSending(connection);
        updateCall({ status: "connected" });
      } else if (connection.connectionState === "disconnected") {
        updateCall({ status: "connecting" });
        if (connectionTimerRef.current !== null) window.clearTimeout(connectionTimerRef.current);
        connectionTimerRef.current = window.setTimeout(() => {
          if (peerRef.current?.connectionState === "disconnected") {
            socketRef.current?.emit("call:end", { callId, status: "failed" });
            releaseMedia();
            onHistoryChanged();
          }
        }, 10_000);
      } else if (connection.connectionState === "failed") {
        reportFailure(new Error("The peer-to-peer media connection failed."));
        socketRef.current?.emit("call:end", { callId, status: "failed" });
        releaseMedia();
        onHistoryChanged();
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
        socket.emit("call:decline", { callId: event.callId });
        return;
      }
      setCallError("");
      const next: CallView = {
        id: event.callId,
        peerId: event.callerId,
        peerName: event.callerName,
        kind: event.kind,
        direction: "incoming",
        status: "incoming",
        elapsedSeconds: 0,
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
        if (!connection) throw new Error("The call media connection is not ready.");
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

    socket.on("call:signal", async (event: CallSignal) => {
      const call = activeCallRef.current;
      const connection = peerRef.current;
      if (!call || call.id !== event.callId || !connection) return;
      try {
        if (event.description) {
          await connection.setRemoteDescription(new RTCSessionDescription(event.description));
          for (const candidate of pendingCandidatesRef.current) {
            await connection.addIceCandidate(new RTCIceCandidate(candidate));
          }
          pendingCandidatesRef.current = [];
          if (event.description.type === "offer") {
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            await sendSignal(call.id, call.peerId, { description: connection.localDescription?.toJSON() });
          }
        }
        if (event.candidate) {
          if (connection.remoteDescription) await connection.addIceCandidate(new RTCIceCandidate(event.candidate));
          else pendingCandidatesRef.current.push(event.candidate);
        }
      } catch (error) {
        if (activeCallRef.current?.id !== call.id) return;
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
      if (activeCallRef.current?.id !== event.callId) return;
      releaseMedia();
      if (event.status === "missed") onProblem("No answer. This call was saved as missed.");
      else if (event.status === "declined") onProblem("The other account did not answer. This call was saved as missed.");
      else if (event.status === "failed") onProblem("The call could not connect. Check the internet on both phones and try again.");
      else if (event.status === "cancelled") onProblem("The other account cancelled the call.");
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

  useEffect(() => {
    if (activeCall?.status !== "connected") return;
    const timer = window.setInterval(() => {
      if (connectedAtRef.current !== null) {
        updateCall({ elapsedSeconds: Math.floor((Date.now() - connectedAtRef.current) / 1000) });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.status, updateCall]);

  // Device labels and the full camera list are only available once access has been granted.
  const detectCameras = useCallback(async (stream: MediaStream) => {
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    setCameraFacing(track.getSettings().facingMode === "environment" ? "environment" : "user");
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    setCameraCount(devices.filter((device) => device.kind === "videoinput").length);
  }, []);

  const startCall = useCallback(async (recipientId: string, peerName: string, kind: CallKind) => {
    if (activeCallRef.current || startingRef.current) throw new Error("Finish the current call before starting another.");
    startingRef.current = true;
    let callId: string | null = null;
    loadServerIce();
    try {
      await waitForSocket();
      setCallError("");
      const result = await emitWithAck<{ callId: string; status: "ringing" }>("call:start", { recipientId, kind });
      callId = result.callId;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone and camera access is unavailable in this browser.");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioTrackConstraints(noiseSuppression, audioTouchUp, audioSettingsSupport),
        video: kind === "video" && (savingCallData() ? lowVideo : true),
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
        elapsedSeconds: 0,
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
      throw new Error("This incoming call is no longer available.");
    }
    acceptingRef.current = true;
    setCallError("");
    loadServerIce();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone and camera access is unavailable in this browser.");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioTrackConstraints(noiseSuppression, audioTouchUp, audioSettingsSupport),
        video: call.kind === "video" && (savingCallData() ? lowVideo : true),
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
      socketRef.current?.emit("call:decline", { callId: call.id });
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
    if (!stream || !oldTrack) throw new Error("Camera switching is unavailable for this call.");
    if (flippingRef.current) return;
    flippingRef.current = true;
    const oldId = oldTrack.getSettings().deviceId;
    const nextFacing = cameraFacing === "user" ? "environment" : "user";
    try {
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
      if (cameras.length < 2) throw new Error("This device has only one camera.");
      const nextCamera = cameras[(cameras.findIndex((camera) => camera.deviceId === oldId) + 1) % cameras.length];
      // Many phones refuse to open a second camera while the first is running.
      oldTrack.stop();
      const open = async (video: MediaTrackConstraints) => (await navigator.mediaDevices.getUserMedia({ video })).getVideoTracks()[0];
      let track: MediaStreamTrack;
      let failed = false;
      try {
        track = await open({ facingMode: { exact: nextFacing } });
      } catch {
        try {
          track = await open({ deviceId: { exact: nextCamera.deviceId } });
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
      if (failed) throw new Error("The other camera could not be opened.");
      setCameraFacing(nextFacing);
    } finally {
      flippingRef.current = false;
    }
  }, [cameraFacing]);

  const toggleNoiseSuppression = useCallback(async () => {
    if (!audioSettingsSupport.noiseSuppression) throw new Error("Noise suppression is not supported by this browser.");
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) throw new Error("Join a call before changing audio processing.");
    const enabled = !noiseSuppression;
    await track.applyConstraints({ noiseSuppression: enabled });
    setNoiseSuppression(enabled);
  }, [audioSettingsSupport.noiseSuppression, noiseSuppression]);

  const toggleAudioTouchUp = useCallback(async () => {
    if (!audioSettingsSupport.audioTouchUp) throw new Error("Audio touch-up is not supported by this browser.");
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) throw new Error("Join a call before changing audio processing.");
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
    toggleNoiseSuppression,
    toggleAudioTouchUp,
  };
}
