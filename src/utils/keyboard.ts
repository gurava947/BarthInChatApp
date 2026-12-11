// The phone's keyboard. While it is open the bottom bar steps aside, and on an iPhone (where the keyboard lies
// over the page instead of making it shorter) the app ends where the keyboard begins.

export function watchKeyboard() {
  const view = window.visualViewport;
  if (!view) return;
  const root = document.documentElement;
  let width = 0;
  let tallest = 0;
  const update = () => {
    if (view.scale > 1.05) return; // zoomed in with two fingers: not the keyboard
    if (width !== window.innerWidth) { width = window.innerWidth; tallest = 0; }
    tallest = Math.max(tallest, window.innerHeight, view.height);
    const typing = document.activeElement?.matches("input, textarea, select, [contenteditable=true]");
    const open = Boolean(typing) && width < 768 && tallest - view.height > 140;
    root.classList.toggle("has-keyboard", open);
    root.style.setProperty("--keyboard", open ? `${Math.max(0, Math.round(window.innerHeight - view.height))}px` : "0px");
    if (open && view.offsetTop > 0) window.scrollTo(0, 0);
  };
  view.addEventListener("resize", update);
  document.addEventListener("focusin", update);
  document.addEventListener("focusout", () => window.setTimeout(update, 80));
  update();
}
