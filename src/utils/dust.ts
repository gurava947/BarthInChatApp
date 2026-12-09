import { animationsEnabled, getPrefs } from "./prefs";

const duration = 700;

/**
 * Breaks an element into drifting particles from left to right, then closes the gap it leaves.
 * Returns a function that restores the element if the delete fails.
 */
export async function dissolve(selector: string): Promise<() => void> {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(selector));
  if (!rows.length) return () => undefined;
  const style = getPrefs().deleteAnimation;
  if (style === "slide" && animationsEnabled()) {
    // Slide out to the side, then close the gap.
    const slides = rows.map((row) => {
      const height = `${row.getBoundingClientRect().height}px`;
      row.style.overflow = "hidden";
      return row.animate([
        { height, opacity: 1, transform: "translateX(0)" },
        { height, opacity: 0, transform: "translateX(60px)", offset: 0.6 },
        { height: "0px", opacity: 0, transform: "translateX(60px)", marginTop: row.classList.contains("message-row") ? "-13px" : "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px" },
      ], { duration: 360, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
    });
    await Promise.all(slides.map((animation) => animation.finished.catch(() => undefined)));
    return () => { slides.forEach((animation) => animation.cancel()); rows.forEach((row) => { row.style.overflow = ""; }); };
  }
  if (style === "none" || !animationsEnabled()) {
    // No motion: just hide the rows, so an undo can bring them back.
    rows.forEach((row) => { row.style.display = "none"; });
    return () => rows.forEach((row) => { row.style.display = ""; });
  }
  const pieces = rows.map((row) => {
    const bubble = row.querySelector<HTMLElement>(".message-bubble") ?? row;
    const box = bubble.getBoundingClientRect();
    const style = getComputedStyle(bubble);
    // Gradient bubbles have no background colour, so take the first colour of the gradient.
    const color = style.backgroundColor !== "rgba(0, 0, 0, 0)"
      ? style.backgroundColor
      : /rgba?\([^)]+\)/.exec(style.backgroundImage)?.[0] ?? "#8a8a8a";
    return { row, bubble, box, color };
  });

  const canvas = document.createElement("canvas");
  canvas.className = "dust-canvas";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const context = canvas.getContext("2d");
  if (!context) return () => undefined;
  document.body.append(canvas);

  // One shared particle budget keeps large selections smooth.
  const budget = Math.min(2400, pieces.length * 800) / pieces.length;
  const particles = pieces.flatMap(({ box, color }) => Array.from({ length: Math.floor(budget) }, () => {
    const x = box.left + Math.random() * box.width;
    return {
      x, y: box.top + Math.random() * box.height, color,
      delay: ((x - box.left) / box.width) * 0.45,
      vx: 20 + Math.random() * 70, vy: -50 + Math.random() * 60,
      size: 1 + Math.random() * 2,
    };
  }));

  const fades = pieces.map(({ bubble }) => bubble.animate(
    [{ opacity: 1, clipPath: "inset(0 0 0 0)" }, { opacity: 0.2, clipPath: "inset(0 0 0 100%)" }],
    { duration: duration * 0.6, easing: "linear", fill: "forwards" },
  ));

  await new Promise<void>((resolve) => {
    let start = 0;
    const frame = (time: number) => {
      start ||= time;
      const progress = (time - start) / duration;
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const particle of particles) {
        const life = (progress - particle.delay) / 0.55;
        if (life <= 0 || life >= 1) continue;
        context.globalAlpha = 1 - life;
        context.fillStyle = particle.color;
        context.fillRect(particle.x + particle.vx * life, particle.y + particle.vy * life, particle.size, particle.size);
      }
      if (progress < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
    // Animation frames stop in background tabs; never leave a delete waiting on them.
    window.setTimeout(resolve, duration + 200);
  });
  canvas.remove();

  const collapses = pieces.map(({ row }) => {
    const height = row.getBoundingClientRect().height;
    row.style.overflow = "hidden";
    return row.animate([{ height: `${height}px` }, { height: "0px", marginTop: row.classList.contains("message-row") ? "-13px" : "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 }], { duration: 200, easing: "ease-in-out", fill: "forwards" });
  });
  await Promise.race([
    Promise.all(collapses.map((animation) => animation.finished.catch(() => undefined))),
    new Promise((resolve) => window.setTimeout(resolve, 400)),
  ]);
  return () => {
    [...fades, ...collapses].forEach((animation) => animation.cancel());
    pieces.forEach(({ row }) => { row.style.overflow = ""; });
  };
}
