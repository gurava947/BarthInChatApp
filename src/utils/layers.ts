// What is open on top of the page: dialogs, menus, panels, the photo viewer. The last thing opened is the
// first to close, with the Escape key or with the phone's Back button.
import { useEffect, useRef } from "react";

const stack: { close: () => void }[] = [];

/** Closes whatever is on top. False when nothing is open. */
export function closeTopLayer() {
  const top = stack[stack.length - 1];
  top?.close();
  return Boolean(top);
}

/** Puts something on the stack for as long as it is shown. */
export function useLayer(onClose: () => void, shown = true) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!shown) return;
    const layer = { close: () => close.current() };
    stack.push(layer);
    return () => { stack.splice(stack.indexOf(layer), 1); };
  }, [shown]);
}

// Before anything else hears the key, so one press closes one thing.
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing || !closeTopLayer()) return;
  event.preventDefault();
  event.stopPropagation();
}, true);
