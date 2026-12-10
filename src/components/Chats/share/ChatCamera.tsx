import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../Icon";
import { filtersWork, photoFilters } from "./PhotoEditor";
import { ShareIcon } from "./ShareIcons";

type Mode = "photo" | "video" | "note";
const modes = [["photo", "Photo"], ["video", "Video"], ["note", "Round video"]] as const;
const mostSeconds = { photo: 0, video: 180, note: 60 };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** The camera inside a chat. What you see, with its effect, is what is sent. */
export function ChatCamera({ onCapture, onGallery, onClose }: { onCapture: (file: File) => void; onGallery: () => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("photo");
  const [front, setFront] = useState(false);
  const [look, setLook] = useState("");
  const [looksOpen, setLooksOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const [lit, setLit] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const view = useRef({ mode, front, look });
  view.current = { mode, front, look };
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    let active = true;
    let frame = 0;
    setReady(false);
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || !video.videoWidth) return;
      const { mode: now, front: mirrored, look: css } = view.current;
      const scale = Math.min(1, (now === "photo" ? 1920 : 1280) / Math.max(video.videoWidth, video.videoHeight));
      const side = Math.min(video.videoWidth, video.videoHeight);
      const width = now === "note" ? 480 : Math.round(video.videoWidth * scale);
      const height = now === "note" ? 480 : Math.round(video.videoHeight * scale);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      const ink = canvas.getContext("2d")!;
      ink.save();
      if (mirrored) { ink.translate(width, 0); ink.scale(-1, 1); }
      if (css && filtersWork) ink.filter = css;
      if (now === "note") ink.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 480, 480);
      else ink.drawImage(video, 0, 0, width, height);
      ink.restore();
    };
    const start = async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: front ? "user" : "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (!active) return media.getTracks().forEach((track) => track.stop());
        stream.current = media;
        if (videoRef.current) {
          videoRef.current.srcObject = media;
          await videoRef.current.play();
        }
        if (!active) return;
        setError("");
        setReady(true);
        draw();
      } catch (cause) {
        if (active) setError(cause instanceof DOMException && cause.name === "NotAllowedError" ? "Allow the camera in your browser to take a photo." : "No camera could be opened. Another app may be using it.");
      }
    };
    void start();
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [front]);

  const torch = async (on: boolean) => {
    const track = stream.current?.getVideoTracks()[0];
    try {
      if ((track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) {
        await track!.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
        return true;
      }
    } catch { /* this camera has no light */ }
    return false;
  };
  const toFile = (blob: Blob, name: string) => new File([blob], name, { type: blob.type.split(";")[0] });
  const takePhoto = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Without a light on the camera, the screen itself lights up.
    const screen = flash && !(await torch(true));
    if (flash) {
      if (screen) setLit(true);
      await new Promise((resolve) => window.setTimeout(resolve, 260));
    }
    canvas.toBlob((blob) => {
      setLit(false);
      if (flash) void torch(false);
      if (blob) onCapture(toFile(blob, `photo-${Date.now()}.jpg`));
    }, "image/jpeg", 0.92);
  };
  const record = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const type = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((item) => MediaRecorder.isTypeSupported(item));
    if (!type) return setError("This browser cannot record video.");
    const kind = mode;
    let sound: MediaStream;
    try {
      sound = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError("Allow the microphone to record a video.");
    }
    if (flash) void torch(true);
    const film = canvas.captureStream(30);
    sound.getAudioTracks().forEach((track) => film.addTrack(track));
    const parts: Blob[] = [];
    const machine = new MediaRecorder(film, { mimeType: type, videoBitsPerSecond: kind === "note" ? 1_200_000 : 3_000_000 });
    recorder.current = machine;
    keep.current = false;
    const began = Date.now();
    const timer = window.setInterval(() => {
      const spent = (Date.now() - began) / 1000;
      setSeconds(spent);
      if (spent >= mostSeconds[kind]) { keep.current = true; machine.stop(); }
    }, 200);
    machine.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
    machine.onstop = () => {
      window.clearInterval(timer);
      film.getTracks().forEach((track) => track.stop());
      sound.getTracks().forEach((track) => track.stop());
      setRecording(false);
      setSeconds(0);
      void torch(false);
      if (!keep.current || !parts.length) return;
      const blob = new Blob(parts, { type: type.split(";")[0] });
      onCapture(toFile(blob, `${kind === "note" ? "videonote" : "video"}-${Date.now()}.${blob.type === "video/mp4" ? "mp4" : "webm"}`));
    };
    machine.start(500);
    setRecording(true);
  };
  const shutter = () => {
    if (!ready) return;
    if (mode === "photo") return void takePhoto();
    if (!recording) return void record();
    keep.current = true;
    recorder.current?.stop();
  };

  return createPortal(<div className={`chat-camera is-${mode}${recording ? " is-recording" : ""}`} role="dialog" aria-modal="true" aria-label="Camera" onClick={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()}>
    <header>
      <button type="button" className="round-button" aria-label="Close camera" onClick={onClose}><Icon name="close" /></button>
      {recording ? <b className="camera-clock" role="timer">{clock(seconds)}</b> : <span />}
      <button type="button" className="round-button" aria-label={flash ? "Flash on" : "Flash off"} aria-pressed={flash} onClick={() => setFlash(!flash)}><ShareIcon name={flash ? "flash" : "flashOff"} /></button>
    </header>
    <div className="camera-view">
      <video ref={videoRef} muted playsInline aria-hidden="true" />
      <canvas ref={canvasRef} className={ready ? "is-ready" : ""} />
      {recording && mode === "note" && <svg className="note-ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="60" strokeDasharray={`${seconds} 60`} /></svg>}
      {error && <div className="camera-error" role="alert"><p>{error}</p><button type="button" className="pill-button" onClick={onGallery}>Choose from gallery</button></div>}
    </div>
    {lit && <i className="camera-lit" aria-hidden="true" />}
    <footer>
      {looksOpen && filtersWork && <div className="camera-looks">{photoFilters.map(([name, css]) => <button type="button" key={name} aria-pressed={look === css} onClick={() => setLook(css)}>{name === "Original" ? "None" : name}</button>)}</div>}
      <div className="camera-buttons">
        {filtersWork ? <button type="button" className="round-button" aria-label="Effects" aria-pressed={looksOpen} onClick={() => setLooksOpen(!looksOpen)}><ShareIcon name="effects" /></button> : <span className="round-button" />}
        <button type="button" className="shutter" aria-label={mode === "photo" ? "Take photo" : recording ? "Stop recording" : "Start recording"} disabled={!ready} onClick={shutter}><i /></button>
        <button type="button" className="round-button" aria-label="Switch camera" disabled={recording} onClick={() => setFront(!front)}><Icon name="flipCamera" /></button>
      </div>
      <div className="camera-modes" role="tablist" aria-label="Camera mode">{modes.map(([id, name]) => <button type="button" role="tab" key={id} aria-selected={mode === id} disabled={recording} onClick={() => setMode(id)}>{name}</button>)}</div>
    </footer>
  </div>, document.querySelector(".app-shell") ?? document.body);
}
