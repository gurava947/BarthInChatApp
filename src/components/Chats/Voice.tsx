import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon";
import { getPrefs } from "../../utils/prefs";

const maximumSeconds = 300;
const barCount = 36;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Replaces the composer while a voice message is being recorded: timer, live level, cancel and send. */
export function VoiceRecorder({ onSend, onClose, onError }: {
  onSend: (file: File) => void;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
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
        return fail("Voice messages need a supported browser on localhost or HTTPS.");
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) return fail("This browser does not support a compatible voice recording format.");
      const { microphoneId, pauseWhileRecording } = getPrefs();
      if (pauseWhileRecording) document.querySelectorAll<HTMLMediaElement>("audio, video:not([autoplay])").forEach((media) => media.pause());
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, ...(microphoneId ? { deviceId: { ideal: microphoneId } } : {}) } });
      } catch {
        if (!cancelled) fail("Allow microphone access to record a voice message.");
        return;
      }
      if (cancelled) return release();
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        release();
        if (cancelled) return;
        if (sendOnStop.current && chunks.length) {
          const type = mimeType.split(";")[0];
          const extension = type === "audio/ogg" ? "ogg" : type === "audio/mp4" ? "m4a" : "webm";
          callbacks.current.onSend(new File(chunks, `voice-message-${Date.now()}.${extension}`, { type }));
        }
        callbacks.current.onClose();
      };
      recorder.start(250);
      setReady(true);

      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0) / 128;
        setLevels((current) => [...current.slice(-(barCount - 1)), peak]);
        const elapsed = (Date.now() - startedAt) / 1000;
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

  return <div className="voice-recorder" role="group" aria-label="Recording voice message" onKeyDown={(event) => { if (event.key === "Escape") finish(false); }}>
    <button type="button" className="composer-tool voice-cancel" aria-label="Cancel voice message" onClick={() => finish(false)}><Icon name="delete" /></button>
    <span className="voice-recording-dot" aria-hidden="true" />
    <span className="voice-clock" role="timer">{clock(seconds)}</span>
    <span className="voice-levels" aria-hidden="true">{levels.map((level, index) => <i key={index} style={{ height: `${Math.max(12, Math.min(100, level * 220))}%` }} />)}</span>
    <button type="button" className="send-button" aria-label="Send voice message" disabled={!ready} onClick={() => finish(true)} autoFocus><Icon name="send" size={19} /></button>
  </div>;
}

/** Waveform player with seeking and playback speed. */
export function VoicePlayer({ url, name }: { url: string; name: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [bars, setBars] = useState<number[]>(() => Array.from({ length: barCount }, () => 0.25));
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);

  useEffect(() => {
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
  }, [url]);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) return audio.pause();
    if (getPrefs().pauseOthersWhilePlaying) document.querySelectorAll<HTMLMediaElement>("audio, video:not([autoplay])").forEach((other) => { if (other !== audio) other.pause(); });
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

  return <div className="voice-player">
    <button type="button" className="voice-play" aria-label={playing ? "Pause voice message" : `Play ${name}`} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={22} /></button>
    <span className="voice-body">
      <span className="voice-wave" role="slider" tabIndex={0} aria-label="Seek voice message" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(position)}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          seek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
        }}
        onKeyDown={(event) => {
          if (!duration || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
          event.preventDefault();
          seek(Math.min(1, Math.max(0, (position + (event.key === "ArrowRight" ? 5 : -5)) / duration)));
        }}>
        {bars.map((bar, index) => <i key={index} className={duration && index / barCount < position / duration ? "is-played" : ""} style={{ height: `${bar * 100}%` }} />)}
      </span>
      <small>{clock(playing || position ? position : duration)}</small>
    </span>
    <button type="button" className="voice-rate" aria-label={`Playback speed ${rate}x`} onClick={nextRate}>{rate}×</button>
    <audio ref={audioRef} className="voice-audio" preload="metadata" src={url}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
      onEnded={() => { setPlaying(false); setPosition(0); }} />
  </div>;
}
