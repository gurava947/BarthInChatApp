/** Slides matching elements out and collapses their space. Returns a function that undoes it. */
export async function animateRemoval(selector: string): Promise<() => void> {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  const animations = [...document.querySelectorAll<HTMLElement>(selector)].map((element) => {
    const height = `${element.offsetHeight}px`;
    const collapsed = { height: "0px", minHeight: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", borderWidth: "0px" };
    return element.animate([
      { height, opacity: 1, transform: "translateX(0)", overflow: "hidden" },
      { height, opacity: 0, transform: "translateX(48px)", overflow: "hidden", offset: 0.55 },
      { ...collapsed, opacity: 0, transform: "translateX(48px)", overflow: "hidden" },
    ], { duration: 340, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
  });
  await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
  return () => animations.forEach((animation) => animation.cancel());
}
