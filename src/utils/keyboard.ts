/** Rings around what has the focus are for people who move with the Tab key. A click or a tap takes them away again. */
export function watchTabKey() {
  const root = document.documentElement;
  window.addEventListener("keydown", (event) => { if (event.key === "Tab") root.classList.add("by-tab"); }, true);
  window.addEventListener("pointerdown", () => root.classList.remove("by-tab"), true);
}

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
    // Every element inherits the variable, so it is written only when the keyboard's height is new.
    const height = open ? `${Math.max(0, Math.round(window.innerHeight - view.height))}px` : "0px";
    if (root.classList.contains("has-keyboard") !== open) root.classList.toggle("has-keyboard", open);
    if (root.style.getPropertyValue("--keyboard") !== height) root.style.setProperty("--keyboard", height);
    if (open && view.offsetTop > 0) window.scrollTo(0, 0);
  };
  view.addEventListener("resize", update);
  document.addEventListener("focusin", update);
  document.addEventListener("focusout", () => window.setTimeout(update, 80));
  update();
}
