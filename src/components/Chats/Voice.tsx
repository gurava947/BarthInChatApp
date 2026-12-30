import { listen } from "../../utils/speech";
import { t } from "../../i18n";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "../Icon";
import { buzz, getPrefs, usePrefs } from "../../utils/prefs";
import { loadsByItself } from "../../utils/autoDownload";
import { useLayer } from "../../utils/layers";
import { ShareIcon } from "./share/ShareIcons";
import { clock } from "../../utils/initials";

const maximumSeconds = 300;
const barCount = 36;


/** Over the composer while recording: slide up to lock, left to cancel, pause to listen, then send. */
export function VoiceRecorder({ onSend, onClose, onError, hold }: {
  /** Where the finger went down, when recording began by holding the button. */
  hold?: { x: number; y: number } | null;
  onSend: (file: File, transcript?: string) => void;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(!hold);
  const [pull, setPull] = useState({ x: 0, y: 0 });
  const [draft, setDraft] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const wordsRef = useRef<ReturnType<typeof listen>>(null);
  const readyRef = useRef(false);
  const parts = useRef<Blob[]>([]);
  const every = useRef<number[]>([]);
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft); }, [draft]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sendOnStop = useRef(false);
  const callbacks = useRef({ onSend, onClose, onError });
  callbacks.current = { onSend, onClose, onError };

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let timer = 0;
    const release = () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close().catch(() => undefined);
      context = null;
    };
    const fail = (message: string) => {
      release();
      callbacks.current.onError(message);
      callbacks.current.onClose();
    };
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        return fail(t("Voice messages do not work in this browser."));
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) return fail(t("Voice messages do not work in this browser."));
      const { microphoneId, pauseWhileRecording } = getPrefs();
      if (pauseWhileRecording) document.querySelectorAll<HTMLMediaElement>("audio, video:not([autoplay])").forEach((media) => media.pause());
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, ...(microphoneId ? { deviceId: { ideal: microphoneId } } : {}) } });
      } catch {
        if (!cancelled) fail(t("Allow microphone access to record a voice message."));
        return;
      }
      if (cancelled) return release();
      const chunks: Blob[] = [];
      parts.current = chunks;
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      // Voice to text: the words are written down while recording and go with the voice message.
      const { voiceText, language } = getPrefs();
      const words = voiceText ? listen(language === "te" ? "te-IN" : navigator.language || "en-IN") : null;
      wordsRef.current = words;
      recorder.onstop = () => {
        release();
        if (cancelled) { words?.cancel(); return; }
        if (sendOnStop.current && chunks.length) {
          const type = mimeType.split(";")[0];
          const extension = type === "audio/ogg" ? "ogg" : type === "audio/mp4" ? "m4a" : "webm";
          const file = new File(chunks, `voice-message-${Date.now()}.${extension}`, { type });
          if (words) void words.finish().then((text) => { callbacks.current.onSend(file, text || undefined); callbacks.current.onClose(); });
          else { callbacks.current.onSend(file); callbacks.current.onClose(); }
          return;
        }
        words?.cancel();
        callbacks.current.onClose();
      };
      recorder.start(250);
      readyRef.current = true;
      setReady(true);
      buzz(12);

      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let spent = 0;
      let last = Date.now();
      timer = window.setInterval(() => {
        const now = Date.now();
        if (!pausedRef.current) spent += now - last;
        last = now;
        if (pausedRef.current) return;
        analyser.getByteTimeDomainData(samples);
        const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0) / 128;
        every.current.push(peak);
        setLevels((current) => [...current.slice(-59), peak]);
        const elapsed = spent / 1000;
        setSeconds(elapsed);
        if (elapsed >= maximumSeconds) {
          sendOnStop.current = true;
          recorder.stop();
        }
      }, 100);
    };
    void start();
    return () => {
      cancelled = true;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      release();
    };
  }, []);

  const finish = (send: boolean) => {
    sendOnStop.current = send;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    else onClose();
  };

  const pause = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    if (recorder.state === "paused") {
      pausedRef.current = false;
      setDraft(null);
      wordsRef.current?.resume();
      recorder.resume();
      return;
    }
    pausedRef.current = true;
    recorder.addEventListener("dataavailable", () => setDraft(URL.createObjectURL(new Blob(parts.current, { type: recorder.mimeType }))), { once: true });
    wordsRef.current?.pause();
    recorder.pause();
    recorder.requestData();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useLayer(() => finish(false));
  // Holding the button: let go to send, slide up to keep recording, slide left to throw it away.
  useEffect(() => {
    if (!hold || locked) return;
    const began = Date.now();
    const move = (event: PointerEvent) => {
      const x = Math.min(0, event.clientX - hold.x);
      const y = Math.min(0, event.clientY - hold.y);
      if (y < -78) { buzz(18); setPull({ x: 0, y: 0 }); setLocked(true); return; }
      if (x < -110) return finishRef.current(false);
      setPull(Math.abs(x) > Math.abs(y) ? { x, y: 0 } : { x: 0, y });
    };
    const up = () => {
      // A quick tap, or a permission question in between, carries on hands-free.
      if (!readyRef.current || Date.now() - began < 450) setLocked(true);
      else finishRef.current(true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [hold, locked]);

  return <div className={`voice-recorder${locked ? " is-locked" : " is-held"}${draft ? " is-paused" : ""}`} role="group" aria-label={t("Recording voice message")}>
    {locked
      ? <button type="button" className="composer-tool voice-cancel" aria-label={t("Cancel voice message")} onClick={() => finish(false)}><Icon name="delete" /></button>
      : <span className="voice-recording-dot" aria-hidden="true" />}
    {draft
      ? <VoicePlayer url={draft} name={t("your message")} bars={every.current} seconds={seconds} />
      : <>
        {locked && <span className="voice-recording-dot" aria-hidden="true" />}
        <span className="voice-clock" role="timer">{clock(seconds)}</span>
        {locked
          ? <span className="voice-levels" aria-hidden="true">{levels.map((level, index) => <i key={index} style={{ transform: `scaleY(${Math.max(10, Math.min(100, level * 220)) / 100})` }} />)}</span>
          : <span className="voice-slide" style={{ transform: `translateX(${pull.x * 0.6}px)`, opacity: 1 + pull.x / 120 }}><Icon name="back" size={17} /> {t("Slide to cancel")}</span>}
      </>}
    {locked && <button type="button" className="composer-tool voice-pause" aria-label={draft ? t("Continue recording") : t("Pause recording")} disabled={!ready} onClick={pause}><Icon name={draft ? "mic" : "pause"} size={21} /></button>}
    {locked
      ? <button type="button" className="send-button" aria-label={t("Send voice message")} disabled={!ready} onClick={() => finish(true)} autoFocus><Icon name="send" size={19} /></button>
      : <><span className="voice-lock" style={{ transform: `translateY(${pull.y * 0.4}px)` }} aria-hidden="true"><ShareIcon name="lock" size={18} /><ShareIcon name="up" size={16} /></span><span className="voice-held" style={{ transform: `translate(${pull.x}px, ${pull.y}px) scale(${1.5 + (levels[levels.length - 1] ?? 0) * 0.9})` }} aria-hidden="true"><Icon name="mic" size={19} /></span></>}
  </div>;
}

/** Waveform player with seeking and playback speed. */
export function VoicePlayer({ url, name, bars: given, seconds, size = 0 }: { url: string; name: string; bars?: number[]; seconds?: number; size?: number }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  // A voice message above the size set for this network (Auto-download media) loads when it is played, not before.
  const prefs = usePrefs();
  const early = size === 0 || loadsByItself(prefs.autoDownload, "files", size);
  const [bars, setBars] = useState<number[]>(() => {
    if (!given?.length) return Array.from({ length: barCount }, () => 0.25);
    const most = Math.max(...given, 0.01);
    return Array.from({ length: barCount }, (_value, bar) => Math.max(0.14, Math.max(...given.slice(Math.floor(bar * given.length / barCount), Math.floor((bar + 1) * given.length / barCount) + 1), 0) / most));
  });
  const [duration, setDuration] = useState(seconds ?? 0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);

  useEffect(() => {
    if (given || !early) return;
    let active = true;
    const load = async () => {
      const response = await fetch(url);
      if (!response.ok) return;
      const context = new AudioContext();
      try {
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (!active) return;
        const data = buffer.getChannelData(0);
        const size = Math.max(1, Math.floor(data.length / barCount));
        const peaks = Array.from({ length: barCount }, (_value, bar) => {
          let peak = 0;
          for (let index = bar * size; index < Math.min(data.length, (bar + 1) * size); index += 16) peak = Math.max(peak, Math.abs(data[index]));
          return peak;
        });
        const loudest = Math.max(...peaks, 0.01);
        setBars(peaks.map((peak) => Math.max(0.14, peak / loudest)));
        setDuration(buffer.duration);
      } finally {
        void context.close();
      }
    };
    // The plain audio element still plays the file if the waveform cannot be decoded.
    void load().catch(() => undefined);
    return () => { active = false; };
  }, [url, early]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) return audio.pause();
    audio.playbackRate = rate;
    void audio.play().catch(() => setPlaying(false));
  };
  const nextRate = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };
  const seek = (fraction: number) => {
    if (audioRef.current && duration) audioRef.current.currentTime = fraction * duration;
    setPosition(fraction * duration);
  };

  /** The finger draws the place along the wave; a finger that scrolls the chat does not. */
  const drawn = useRef<{ x: number; on: boolean } | null>(null);
  const seekTo = (event: ReactPointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width) seek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  };

  return <div className={`voice-player${playing ? " is-playing" : ""}`}>
    <button type="button" className="voice-play" aria-label={playing ? t("Pause voice message") : t("Play {name}", { name })} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={22} /></button>
    <span className="voice-body">
      <span className="voice-wave" role="slider" tabIndex={0} aria-label={t("Seek voice message")} aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(position)}
        onPointerDown={(event) => { event.stopPropagation(); drawn.current = { x: event.clientX, on: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => { const from = drawn.current; if (!from || (!from.on && Math.abs(event.clientX - from.x) < 5)) return; from.on = true; seekTo(event); }}
        onPointerUp={(event) => { if (drawn.current) seekTo(event); drawn.current = null; }} onPointerCancel={() => { drawn.current = null; }}
        onKeyDown={(event) => {
          if (!duration || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          seek(Math.min(1, Math.max(0, (position + (event.key === "ArrowRight" ? 5 : -5)) / duration)));
        }}>
        {bars.map((bar, index) => <i key={index} className={duration && index / barCount < position / duration ? "is-played" : ""} style={{ transform: `scaleY(${bar})` }} />)}
      </span>
      <small>{clock(playing || position ? position : duration)}</small>
    </span>
    <button type="button" className="voice-rate" aria-label={t("Playback speed {rate}x", { rate })} onClick={nextRate}>{rate}×</button>
    <audio ref={audioRef} className="voice-audio" data-title={given || name.startsWith("voice-") ? t("Voice message") : name} preload={early ? "metadata" : "none"} src={url}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
      onEnded={() => { setPlaying(false); setPosition(0); }} />
  </div>;
}
