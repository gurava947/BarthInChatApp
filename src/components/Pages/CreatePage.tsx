// Create: post, story and reel in one full-screen place, with a camera, effects and templates.
import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import { t } from "../../i18n";
import { buzz } from "../../utils/prefs";
import { Glyph, type GlyphName } from "../Social/Glyph";
import { Face, compact, errorText, useSocial, type CreateMode } from "../Social/context";
import { PostComposer } from "../Social/PostComposer";
import { filterCss, filters, recorderType, renderPhoto, renderVideo, videoFile, type FilterId } from "../Social/renderVideo";
import { Sheet } from "../Chats/Dialogs";
import { useLayer } from "../../utils/layers";
import { withRing, type Ring } from "../../utils/progress";
import { VideoStill } from "../Social/VideoStill";
import { fittingVideo } from "../../utils/speed";
import type { FeedPost } from "../../types";

export type CreateOptions = { seconds?: number; audioUrl?: string; audioName?: string };
type Captured = { blob: Blob; url: string; video: boolean };
type Track = { url: string; name: string };

const lengths = [15, 30, 60, 90];
const speeds = [0.5, 1, 2, 3];
const timers = [0, 3, 10];
const next = <T,>(list: readonly T[], value: T) => list[(list.indexOf(value) + 1) % list.length];

export function CreatePage({ mode: firstMode, options, onClose }: { mode: CreateMode; options?: CreateOptions; onClose: (shared?: CreateMode) => void }) {
  const { feed, publishStory, createPost, notify } = useSocial();
  const [mode, setMode] = useState<CreateMode>(firstMode);
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [textStory, setTextStory] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>("normal");
  const [speed, setSpeed] = useState(1);
  const [seconds, setSeconds] = useState(options?.seconds ?? 15);
  const [timer, setTimer] = useState(0);
  const [track, setTrack] = useState<Track | null>(options?.audioUrl ? { url: options.audioUrl, name: options.audioName ?? t("Original audio") } : null);
  const [flash, setFlash] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("environment");
  const [cameraError, setCameraError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [count, setCount] = useState(0);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [panel, setPanel] = useState<"" | "audio" | "effects">("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState("");
  const [template, setTemplate] = useState<FeedPost | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const countTimer = useRef(0);
  const hold = useRef<{ timer: number; recording: boolean } | null>(null);
  const music = useRef<HTMLAudioElement>(null);
  const alive = useRef(true);
  const needsCamera = (mode === "story" || mode === "reel") && !captured && textStory === null;

  useEffect(() => {
    if (!needsCamera) return;
    let cancelled = false;
    setCameraError("");
    setCameraOn(false);
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(t("The camera is not available in this browser."));
      const video = { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } };
      // A device without a microphone can still record silent video.
      const media = await navigator.mediaDevices.getUserMedia({ video, audio: true }).catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "NotAllowedError") throw cause;
        return navigator.mediaDevices.getUserMedia({ video });
      });
      if (cancelled) { media.getTracks().forEach((item) => item.stop()); return; }
      stream.current = media;
      if (view.current) { view.current.srcObject = media; void view.current.play().catch(() => undefined); }
    };
    start().catch((cause: unknown) => {
      if (!cancelled) setCameraError(cause instanceof DOMException && cause.name === "NotAllowedError" ? t("Allow the camera in your browser, or choose a file from the gallery.") : t("The camera could not be opened. Choose a file from the gallery instead."));
    });
    return () => {
      cancelled = true;
      window.clearInterval(countTimer.current);
      setCount(0);
      if (recorder.current?.state === "recording") { recorder.current.onstop = null; recorder.current.stop(); }
      recorder.current = null;
      setRecording(false);
      stream.current?.getTracks().forEach((item) => item.stop());
      stream.current = null;
      setFlash(false);
    };
  }, [needsCamera, facing]);
  useEffect(() => {
    if (!captured) return;
    return () => URL.revokeObjectURL(captured.url);
  }, [captured]);
  useEffect(() => {
    if (!track?.url.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(track.url);
  }, [track]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useLayer(() => onClose());
  useEffect(() => {
    if (!recording) { setElapsed(0); return; }
    const from = Date.now();
    const id = window.setInterval(() => setElapsed((Date.now() - from) / 1000), 100);
    return () => window.clearInterval(id);
  }, [recording]);
  const limit = mode === "reel" ? seconds * speed : 15;
  useEffect(() => { if (recording && elapsed >= limit) recorder.current?.stop(); }, [elapsed, limit, recording]);

  const keep = (blob: Blob, video: boolean) => {
    setFilter((current) => current);
    setCaptured({ blob, url: URL.createObjectURL(blob), video });
  };
  const startRecording = () => {
    const type = recorderType();
    if (!stream.current || !type) return notify(t("Recording is not available in this browser. Choose a file from the gallery."));
    const parts: Blob[] = [];
    const media = new MediaRecorder(stream.current, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    media.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
    media.onstop = () => {
      setRecording(false);
      const blob = new Blob(parts, { type: type.split(";")[0] });
      if (alive.current && blob.size) keep(blob, true);
    };
    media.start(250);
    recorder.current = media;
    setRecording(true);
    buzz(15);
  };
  const takePhoto = () => {
    const video = view.current;
    if (!video?.videoWidth) return notify(t("The camera is still starting."));
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    // Selfies look the way they did on screen.
    if (facing === "user") { context.translate(canvas.width, 0); context.scale(-1, 1); }
    context.drawImage(video, 0, 0);
    canvas.toBlob((blob) => { if (blob && alive.current) keep(blob, false); }, "image/jpeg", 0.92);
  };
  const afterCountdown = (action: () => void) => {
    if (!timer) return action();
    let left = timer;
    setCount(left);
    window.clearInterval(countTimer.current);
    countTimer.current = window.setInterval(() => {
      left -= 1;
      setCount(left);
      if (left <= 0) { window.clearInterval(countTimer.current); action(); }
    }, 1000);
  };
  const pressShutter = () => {
    if (mode !== "story" || recording || count) return;
    hold.current = { recording: false, timer: window.setTimeout(() => { if (hold.current) { hold.current.recording = true; startRecording(); } }, 350) };
  };
  const releaseShutter = () => {
    const state = hold.current;
    hold.current = null;
    if (!state) return;
    window.clearTimeout(state.timer);
    if (state.recording) recorder.current?.stop();
    else afterCountdown(takePhoto);
  };
  const clickShutter = () => {
    if (mode !== "reel") return;
    if (recording) { recorder.current?.stop(); return; }
    if (count) { window.clearInterval(countTimer.current); setCount(0); return; }
    afterCountdown(startRecording);
  };
  const toggleFlash = () => {
    const lamp = stream.current?.getVideoTracks()[0];
    const able = lamp && "getCapabilities" in lamp && (lamp.getCapabilities() as MediaTrackCapabilities & { torch?: boolean }).torch;
    if (!lamp || !able) return notify(t("This camera has no flash."));
    void lamp.applyConstraints({ advanced: [{ torch: !flash } as MediaTrackConstraintSet] }).then(() => setFlash(!flash), () => notify(t("This camera has no flash.")));
  };
  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const video = file.type.startsWith("video/");
    if (!video && (mode === "reel" || !file.type.startsWith("image/"))) return notify(mode === "reel" ? t("Choose a video to create a reel.") : t("Choose a photo or a video."));
    keep(file, video);
  };
  const pickAudio = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (file) { setTrack({ url: URL.createObjectURL(file), name: file.name.replace(/\.[^.]+$/, "") }); setPanel(""); }
  };
  const share = async (audience: "all" | "close" = "all") => {
    if (busy) return;
    setBusy(t("Sharing…"));
    try {
      if (textStory !== null) await publishStory(null, textStory.trim(), audience);
      else if (captured) {
        const { blob, video } = captured;
        const publish = (file: File, ring?: Ring, from?: number) => mode === "reel" ? createPost("reel", file, caption.trim(), ring, from) : publishStory(file, caption.trim(), audience, ring, from);
        if (!video) await publish(filter === "normal" && blob instanceof File ? blob : filter === "normal" ? new File([blob], `inchat-${Date.now()}.jpg`, { type: "image/jpeg" }) : await renderPhoto(blob, filter));
        else {
          // One ring from start to finish: drawing the filter fills its first part, the upload the rest, and 100% is the end.
          const drawn = filter !== "normal" || speed !== 1 || Boolean(track);
          const share = drawn ? 0.35 : 0;
          await withRing(drawn ? t("Preparing") : t("Uploading"), async (ring) => {
            const file = drawn ? await renderVideo(blob, { filter, speed, audioUrl: track?.url }, (fraction) => ring.set(fraction * share)) : blob instanceof File ? blob : videoFile(blob);
            await publish(file, ring, share);
          }, { auto: false, target: ".so-create .so-review video" });
        }
      }
      notify(mode === "reel" ? t("Reel shared.") : audience === "close" ? t("Shared with close friends.") : t("Story shared."));
      onClose(mode);
    } catch (cause) {
      notify(errorText(cause, t("Could not share this.")));
      if (alive.current) setBusy("");
    }
  };
  const reset = () => { setCaptured(null); setTextStory(null); setFilter("normal"); setCaption(""); };
  // A countdown does not follow into another mode: Reel to Story keeps the same camera, so nothing else ends it.
  const switchMode = (to: CreateMode) => { if (busy || recording) return; window.clearInterval(countTimer.current); setCount(0); reset(); setPanel(""); setTemplate(null); setMode(to); };

  // Templates come from reels people shared here.
  const reels = feed.filter((post) => post.kind === "reel" && post.media?.mimeType.startsWith("video/"));
  const useTemplate = (post: FeedPost, duration: number) => {
    if (post.media) setTrack({ url: post.media.url, name: t("Original audio · {name}", { name: post.authorName }) });
    setSeconds(lengths.find((length) => length >= duration) ?? 90);
    switchMode("reel");
  };

  const swipe = useRef<{ x: number; y: number } | null>(null);
  const order: CreateMode[] = ["post", "story", "reel", "templates"];
  const editing = captured || textStory !== null;
  return <div className="so-create theme-dark" ref={root} role="dialog" aria-modal="true" aria-label={t("Create")}>
    <input ref={gallery} className="visually-hidden" type="file" accept={mode === "reel" ? "video/*" : "image/*,video/*"} tabIndex={-1} aria-hidden="true" onChange={pickFile} />
    <input ref={audioInput} className="visually-hidden" type="file" accept="audio/*" tabIndex={-1} aria-hidden="true" onChange={pickAudio} />
    {mode === "post" && <PostComposer onClose={() => onClose()} onDone={() => onClose("post")} />}
    {mode === "templates" && <Templates reels={reels} opened={template} onOpen={setTemplate} onUse={useTemplate} onClose={() => template ? setTemplate(null) : onClose()} />}
    {(mode === "story" || mode === "reel") && !editing && <div className="so-camera" onPointerDown={(event) => { swipe.current = { x: event.clientX, y: event.clientY }; }} onPointerUp={(event: PointerEvent) => {
      const from = swipe.current;
      swipe.current = null;
      if (!from || recording || (event.target instanceof Element && event.target.closest("button"))) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (dy > 90 && dy > Math.abs(dx)) onClose();
      else if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) { const to = order[order.indexOf(mode) + (dx < 0 ? 1 : -1)]; if (to) switchMode(to); }
    }}>
      <video ref={view} className={facing === "user" ? "is-mirrored" : ""} style={{ filter: filterCss(filter) }} autoPlay muted playsInline onPlaying={() => setCameraOn(true)} aria-label={t("Camera preview")} />
      {!cameraOn && !cameraError && <div className="so-camera-wait" role="status"><i className="busy-ring" /><span>{t("Starting the camera…")}</span></div>}
      {cameraError && <div className="so-camera-error" role="alert"><Glyph name="gallery" size={40} /><p>{cameraError}</p><button type="button" className="so-primary" onClick={() => gallery.current?.click()}>{t("Open gallery")}</button></div>}
      {count > 0 && <span className="so-count" key={count} aria-live="assertive">{count}</span>}
      <header>
        <button type="button" className="so-icon" aria-label={t("Close")} onClick={() => onClose()}><Glyph name="close" size={26} /></button>
        <div>
          <button type="button" aria-label={flash ? t("Flash on") : t("Flash off")} aria-pressed={flash} onClick={toggleFlash}><Glyph name={flash ? "flash" : "flashOff"} size={20} /></button>
          {mode === "reel" && <button type="button" aria-label={t("Speed {speed}×", { speed })} onClick={() => setSpeed(next(speeds, speed))}>{speed}×</button>}
          <button type="button" aria-label={timer ? t("Timer {seconds} seconds", { seconds: timer }) : t("Timer off")} aria-pressed={timer > 0} onClick={() => setTimer(next(timers, timer))}>{timer ? t("{count}s", { count: timer }) : <Glyph name="timer" size={20} />}</button>
        </div>
        <span className="so-icon" aria-hidden="true" />
      </header>
      {mode === "reel" && !recording && <button type="button" className="so-add-audio" onClick={() => setPanel("audio")}><Glyph name="music" size={14} /><span>{track?.name ?? t("Add audio")}</span></button>}
      {!recording && <div className="so-tools">
        {([
          ...(mode === "story" ? [["text", t("Text"), () => setTextStory("")]] : []),
          ...(mode === "reel" ? [["music", t("Audio"), () => setPanel("audio")]] : []),
          ...(cameraError ? [] : [["sparkle", t("Effects"), () => setPanel(panel === "effects" ? "" : "effects")], ["sound", t("Touch up"), () => setFilter(filter === "soft" ? "normal" : "soft")]]),
          ...(mode === "reel" && !cameraError ? [["timer", t("Length {seconds}s", { seconds }), () => setSeconds(next(lengths, seconds))]] : []),
        ] as [GlyphName, string, () => void][]).map(([glyph, label, run]) => <button type="button" key={glyph} aria-label={label} onClick={run}>{glyph === "timer" ? <b>{seconds}</b> : <Glyph name={glyph === "sound" ? "edit" : glyph} size={22} />}<span>{glyph === "timer" ? t("Length") : label}</span></button>)}
      </div>}
      {panel === "effects" && <FilterStrip value={filter} onChange={setFilter} />}
      <button type="button" className={`so-shutter${recording ? " is-recording" : ""}`} style={{ ["--done" as string]: `${Math.min(100, (elapsed / limit) * 100)}%` }} disabled={Boolean(cameraError)}
        aria-label={mode === "reel" ? recording ? t("Stop recording") : t("Record") : t("Take a photo, or hold for video")} onPointerDown={pressShutter} onPointerUp={releaseShutter} onPointerCancel={releaseShutter} onClick={(event) => { if (mode === "story" && event.detail === 0) afterCountdown(takePhoto); else clickShutter(); }} onContextMenu={(event) => event.preventDefault()}><i /></button>
      {recording && <span className="so-rec-time" role="status">{t("{count}s", { count: Math.floor(elapsed) })} / {t("{count}s", { count: Math.round(limit) })}</span>}
      <button type="button" className="so-icon so-open-gallery" aria-label={t("Open gallery")} onClick={() => gallery.current?.click()}><Glyph name="gallery" size={28} /></button>
      <button type="button" className="so-icon so-flip" aria-label={t("Switch camera")} disabled={recording} onClick={() => setFacing(facing === "user" ? "environment" : "user")}><Glyph name="flip" size={26} /></button>
    </div>}
    {editing && <div className="so-review">
      {captured?.video && <video src={captured.url} style={{ filter: filterCss(filter) }} autoPlay loop playsInline data-goes-on="" muted={Boolean(track)} ref={(element) => { if (element) element.playbackRate = speed; }} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = speed; }} aria-label={t("Your video")} />}
      {captured && !captured.video && <img src={captured.url} style={{ filter: filterCss(filter) }} alt={t("Your photo")} />}
      {captured?.video && track && <audio ref={music} src={track.url} autoPlay loop data-goes-on="" />}
      {textStory !== null && <textarea className="so-story-text" autoFocus value={textStory} maxLength={1000} placeholder={t("Type something…")} aria-label={t("Story text")} onChange={(event) => setTextStory(event.target.value)} />}
      <header>
        <button type="button" className="so-icon" aria-label={t("Back to camera")} disabled={Boolean(busy)} onClick={reset}><Glyph name="back" size={26} /></button>
        {captured?.video && mode === "reel" && <div><button type="button" aria-label={t("Speed {speed}×", { speed })} disabled={Boolean(busy)} onClick={() => setSpeed(next(speeds, speed))}>{speed}×</button><button type="button" aria-label={t("Audio")} disabled={Boolean(busy)} onClick={() => setPanel("audio")}><Glyph name="music" size={20} /></button></div>}
        <button type="button" className="so-icon" aria-label={t("Close")} disabled={Boolean(busy)} onClick={() => onClose()}><Glyph name="close" size={26} /></button>
      </header>
      <footer>
        {captured && <FilterStrip value={filter} onChange={setFilter} />}
        {captured && <input value={caption} maxLength={1000} placeholder={t("Add a caption…")} aria-label={t("Caption")} onChange={(event) => setCaption(event.target.value)} />}
        <div>
          {mode === "reel"
            ? <button type="button" className="so-primary" disabled={Boolean(busy)} onClick={() => void share()}>{busy || t("Share reel")}</button>
            : busy ? <button type="button" className="so-primary" disabled>{busy}</button> : <>
              <button type="button" className="so-audience" disabled={textStory !== null && !textStory.trim()} onClick={() => void share()}><OwnFace />{t("Your story")}</button>
              <button type="button" className="so-audience is-close" disabled={textStory !== null && !textStory.trim()} onClick={() => void share("close")}><span><Glyph name="users" size={15} /></span>{t("Close friends")}</button>
            </>}
        </div>
      </footer>
    </div>}
    {!editing && !recording && !template && <nav className="so-modes" aria-label={t("What to create")}>{order.map((item) => <button type="button" key={item} aria-pressed={mode === item} onClick={() => switchMode(item)}>{t(item.toUpperCase())}</button>)}</nav>}
    {panel === "audio" && <Sheet title={t("Add audio")} onClose={() => setPanel("")} className="so-sheet so-audio-sheet">
      <button type="button" className="tg-row" onClick={() => audioInput.current?.click()}><Glyph name="music" size={21} /><span>{t("Choose a song from this device")}</span></button>
      {track && <button type="button" className="tg-row is-danger" onClick={() => { setTrack(null); setPanel(""); }}><Glyph name="close" size={21} /><span>{t("Remove “{name}”", { name: track.name })}</span></button>}
      {reels.length > 0 && <p className="so-group-title">{t("Audio from reels")}</p>}
      {reels.slice(0, 12).map((post) => <button type="button" className="tg-row" key={post.id} onClick={() => { if (post.media) setTrack({ url: post.media.url, name: t("Original audio · {name}", { name: post.authorName }) }); setPanel(""); }}><Face id={post.authorId} name={post.authorName} size={34} /><span>{post.caption || t("Original audio")}<br /><small>{post.authorName}</small></span></button>)}
    </Sheet>}
  </div>;
}

function OwnFace() {
  const { user } = useSocial();
  return <Face id={user.id} name={user.name} size={26} />;
}

function FilterStrip({ value, onChange }: { value: FilterId; onChange: (id: FilterId) => void }) {
  return <div className="so-filters" role="radiogroup" aria-label={t("Effects")}>{filters.map((filter) => <button type="button" key={filter.id} role="radio" aria-checked={value === filter.id} onClick={() => onChange(filter.id)}><i style={{ filter: filter.css }} />{t(filter.label)}</button>)}</div>;
}

function Templates({ reels, opened, onOpen, onUse, onClose }: { reels: FeedPost[]; opened: FeedPost | null; onOpen: (post: FeedPost) => void; onUse: (post: FeedPost, seconds: number) => void; onClose: () => void }) {
  const { feed, react, notify } = useSocial();
  const [tab, setTab] = useState<"browse" | "saved">("browse");
  const [seconds, setSeconds] = useState(0);
  const saveButton = (post: FeedPost) => <button type="button" className="so-icon" aria-label={post.saved ? t("Unsave template") : t("Save template")} onClick={(event) => { event.stopPropagation(); void react(post.id, "save", !post.saved).catch((cause: unknown) => notify(errorText(cause))); }}><Glyph name="save" size={22} filled={post.saved} /></button>;
  const row = (title: string, list: FeedPost[]) => list.length > 0 && <section key={title}><h2>{title}</h2><div className="so-template-grid">{list.map((post) => <div className="so-template" key={post.id}>
    <button type="button" aria-label={t("Open the template by {name}", { name: post.authorName })} onClick={() => onOpen(post)}>{post.media && <VideoStill url={post.media.url} />}</button>
    <span><Face id={post.authorId} name={post.authorName} size={26} /><span><strong>{post.authorName}</strong><small>{t("Original audio")}</small></span></span>
    {saveButton(post)}
  </div>)}</div></section>;
  if (opened) {
    const post = feed.find((item) => item.id === opened.id) ?? opened;
    return <div className="so-template-view">
      <video src={post.media ? fittingVideo(post.media.url) : undefined} autoPlay loop playsInline data-goes-on="" onLoadedMetadata={(event) => setSeconds(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)} aria-label={t("Template by {name}", { name: post.authorName })} />
      <header><button type="button" className="so-icon" aria-label={t("Back to templates")} onClick={onClose}><Glyph name="back" size={26} /></button></header>
      <aside>
        <button type="button" className={`so-reel-action${post.liked ? " is-liked" : ""}`} aria-label={post.liked ? t("Unlike") : t("Like")} onClick={() => void react(post.id, "like", !post.liked).catch((cause: unknown) => notify(errorText(cause)))}><Glyph name="heart" size={28} filled={post.liked} /><span>{compact(post.likeCount)}</span></button>
        {saveButton(post)}
      </aside>
      <div className="so-template-info"><Face id={post.authorId} name={post.authorName} size={36} /><span><strong>{post.authorName}</strong><small>{t("Original audio")}</small></span></div>
      <button type="button" className="so-primary is-light" onClick={() => onUse(post, seconds)}>{t("Use template")}</button>
    </div>;
  }
  return <div className="so-templates">
    <header className="so-bar"><button type="button" className="so-icon" aria-label={t("Close")} onClick={onClose}><Glyph name="close" size={24} /></button>
      <div role="tablist" aria-label={t("Templates")}><button type="button" role="tab" aria-selected={tab === "browse"} onClick={() => setTab("browse")}>{t("Browse")}</button><button type="button" role="tab" aria-selected={tab === "saved"} onClick={() => setTab("saved")}>{t("Saved")}</button></div><span className="so-icon" aria-hidden="true" /></header>
    {tab === "browse"
      ? <>{row(t("Recommended for you"), reels.slice(0, 4))}{row(t("Trending"), reels.slice(4).sort((first, second) => second.likeCount + second.commentCount - first.likeCount - first.commentCount).slice(0, 16))}</>
      : row(t("Saved templates"), reels.filter((post) => post.saved))}
    {!(tab === "browse" ? reels : reels.filter((post) => post.saved)).length && <div className="so-empty"><span><Glyph name="reels" size={34} /></span><strong>{tab === "browse" ? t("No templates yet") : t("No saved templates")}</strong><p>{tab === "browse" ? t("Reels people share on INChat become templates you can use.") : t("Tap the bookmark on a template to keep it here.")}</p></div>}
  </div>;
}
