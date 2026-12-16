import { useEffect, useRef, type CSSProperties } from "react";
import { wallOf } from "../../data/wallpapers";
import { themeById, themeVariables } from "../../theme/themes";
import { mayMove } from "../../utils/prefs";

/** The picture behind the messages moves a little as the phone tilts, or as the mouse travels. */
function useTilt(on: boolean) {
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on || !mayMove("walls")) return;
    let frame = 0;
    const move = (x: number, y: number) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const clamp = (value: number) => Math.max(-1, Math.min(1, value)) * 18;
        stage.current?.style.setProperty("translate", `${clamp(x).toFixed(1)}px ${clamp(y).toFixed(1)}px`);
      });
    };
    const tilt = (event: DeviceOrientationEvent) => { if (event.gamma !== null && event.beta !== null) move(event.gamma / 35, (event.beta - 45) / 45); };
    const mouse = (event: PointerEvent) => { if (event.pointerType === "mouse") move(event.clientX / innerWidth * 2 - 1, event.clientY / innerHeight * 2 - 1); };
    window.addEventListener("deviceorientation", tilt);
    window.addEventListener("pointermove", mouse, { passive: true });
    const layer = stage.current;
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("deviceorientation", tilt);
      window.removeEventListener("pointermove", mouse);
      layer?.style.removeProperty("translate");
    };
  }, [on]);
  return stage;
}

/** iPhones ask before an app may feel the tilt; only a tap may ask. */
export function askForTilt() {
  const sensor = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
  void sensor?.requestPermission?.().catch(() => undefined);
}

/** The background of a chat. `step` changes with every message sent, and the colours travel with it. */
export function ChatWall({ id, themeId, night, viewerId, blur = false, motion = false, step = 0, style }: {
  id: string; themeId: string; night: boolean; viewerId: string; blur?: boolean; motion?: boolean; step?: number; style?: CSSProperties;
}) {
  const theme = themeById(themeId);
  const wall = wallOf(id, viewerId, night, themeVariables(theme, night)["--wall"], theme.live);
  const stage = useTilt(motion);
  return <div className={`chat-wall${blur ? " is-blurred" : ""}${motion ? " has-motion" : ""}`} data-live={wall.live} style={style} aria-hidden="true">
    <div className="wall-stage" ref={stage}>
      <div className="wall-paint" style={wall.paint ? { background: wall.paint } : undefined} />
      {wall.flow && <div className="wall-flow" data-step={step % 4}><b /><b /><b /></div>}
      {wall.mask && <div className="wall-pattern" style={{ ...(wall.tone ? { background: wall.tone, opacity: 0.18 } : {}), maskImage: wall.mask, WebkitMaskImage: wall.mask, maskSize: `${wall.size}px`, WebkitMaskSize: `${wall.size}px` }} />}
    </div>
    {wall.live && Array.from({ length: wall.live === "petals" ? 10 : 3 }, (_, index) => <i key={index} />)}
  </div>;
}
