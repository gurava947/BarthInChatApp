import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { buzz } from "../../utils/prefs";
import { createPortal } from "react-dom";
import { Icon } from "../Icon";
import { useLayer } from "../../utils/layers";

type Reader = (picture: CanvasImageSource, width: number, height: number) => Promise<string>;
type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** Reads QR codes with the browser's own reader where there is one, and with jsQR elsewhere. */
async function makeReader(): Promise<Reader> {
  const Built = (window as Window & { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
  if (Built) {
    try {
      const detector = new Built({ formats: ["qr_code"] });
      return async (picture) => (await detector.detect(picture).catch(() => []))[0]?.rawValue ?? "";
    } catch { /* the browser has the name but not the reader */ }
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  return async (picture, width, height) => {
    const scale = Math.min(1, 640 / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    if (!pen || !canvas.width || !canvas.height) return "";
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return jsQR(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? "";
  };
}

/** The camera, looking for a QR code. `onFound` answers with what is wrong with the code, or nothing when it is right. */
export function Scanner({ title, hint, onFound, onClose }: { title: string; hint: string; onFound: (text: string) => string | void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const reader = useRef<Promise<Reader> | null>(null);
  const found = useRef(onFound);
  found.current = onFound;
  const [problem, setProblem] = useState("");
  const [torch, setTorch] = useState<MediaStreamTrack | null>(null);
  const [lit, setLit] = useState(false);
  const [hit, setHit] = useState(false);
  useLayer(onClose);

  const tell = (text: string) => {
    const wrong = found.current(text);
    if (wrong) { setProblem(wrong); return false; }
    setHit(true);
    buzz(25);
    return true;
  };
  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let timer = 0;
    reader.current ??= makeReader();
    const look = async () => {
      const element = video.current;
      if (!active || !element) return;
      let text = "";
      if (element.readyState >= 2 && element.videoWidth) text = await (await reader.current!)(element, element.videoWidth, element.videoHeight).catch(() => "");
      if (!active || text && tell(text)) return;
      timer = window.setTimeout(() => void look(), text ? 1200 : 140);
    };
    if (!navigator.mediaDevices?.getUserMedia) setProblem(t("This browser cannot use the camera here. Choose a picture instead."));
    else navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } }).then((camera) => {
      if (!active) { camera.getTracks().forEach((track) => track.stop()); return; }
      stream = camera;
      if (video.current) { video.current.srcObject = camera; void video.current.play().catch(() => undefined); }
      const [track] = camera.getVideoTracks();
      if ((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(track);
      void look();
    }).catch(() => { if (active) setProblem(t("INChat may not use the camera. Allow it in the browser, or choose a picture.")); });
    return () => {
      active = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromPicture = async (file: File | undefined) => {
    if (!file) return;
    setProblem("");
    const picture = await createImageBitmap(file).catch(() => null);
    const text = picture ? await (await (reader.current ??= makeReader()))(picture, picture.width, picture.height).catch(() => "") : "";
    if (text) tell(text); else setProblem(t("No code was found in that picture."));
  };
  const flash = () => {
    const next = !lit;
    void torch?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] }).then(() => setLit(next)).catch(() => undefined);
  };
  return createPortal(<div className={`scanner${hit ? " is-hit" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
    <video ref={video} muted playsInline />
    <header><button type="button" aria-label={t("Close")} onClick={onClose}><Icon name="close" size={24} /></button><strong>{title}</strong></header>
    <div className="scanner-frame" aria-hidden="true"><i /><i /><i /><i /><u /></div>
    <p role="status">{problem || hint}</p>
    <footer>
      <label><Icon name="image" size={22} /><span>{t("From a picture")}</span><input type="file" accept="image/*" onChange={(event) => { void fromPicture(event.target.files?.[0]); event.target.value = ""; }} /></label>
      {torch && <button type="button" aria-pressed={lit} onClick={flash}><Icon name="flash" size={22} /><span>{lit ? t("Light off") : t("Light")}</span></button>}
    </footer>
  </div>, document.querySelector(".app-shell") ?? document.body);
}
