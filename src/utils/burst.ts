import { buzz, mayMove } from "./prefs";

/** A reaction lands: the emoji pops up big, and little ones fly off it. */
export function burst(emoji: string, on: Element | null) {
  if (!on || !mayMove("messages") || !mayMove("particles")) return;
  buzz(12);
  const { left, top, width, height } = on.getBoundingClientRect();
  const x = left + Math.min(width / 2, 90);
  const y = top + height - 6;
  const put = (size: number, frames: Keyframe[], duration: number, delay = 0) => {
    const spot = document.createElement("span");
    spot.className = "reaction-burst";
    spot.setAttribute("aria-hidden", "true");
    spot.textContent = emoji;
    spot.style.cssText = `left:${x}px;top:${y}px;font-size:${size}px`;
    document.body.append(spot);
    void spot.animate(frames, { duration, delay, easing: "cubic-bezier(.2, .8, .3, 1)", fill: "both" }).finished.catch(() => undefined).finally(() => spot.remove());
  };
  const at = "translate(-50%, -50%) ";
  put(46, [{ transform: `${at}scale(0)`, opacity: 0 }, { transform: `${at}scale(1.25) rotate(-9deg)`, opacity: 1, offset: 0.35 }, { transform: `${at}scale(1) rotate(6deg)`, opacity: 1, offset: 0.6 }, { transform: `${at}scale(.4)`, opacity: 0 }], 760);
  for (let index = 0; index < 8; index += 1) {
    const turn = index / 8 * Math.PI * 2 + Math.random() * 0.5;
    const far = 42 + Math.random() * 38;
    put(15 + Math.random() * 8, [{ transform: `${at}scale(.2)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: `translate(calc(-50% + ${Math.cos(turn) * far}px), calc(-50% + ${Math.sin(turn) * far - 22}px)) scale(1) rotate(${Math.cos(turn) * 50}deg)`, opacity: 0 }], 720, 120);
  }
}
