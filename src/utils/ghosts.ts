// Dialogs leave as smoothly as they came: when one is taken off the page it plays its way out first.
import { animationsEnabled } from "./prefs";

const backdrops = ".chat-theme-backdrop, .chat-tools-backdrop, .feed-modal-backdrop, .profile-modal-backdrop, .forward-backdrop, .tg-backdrop, .modal-backdrop, .call-settings-backdrop, .profile-delete-backdrop, .delete-confirm-backdrop, .so-sheet-backdrop";

export function watchDialogs() {
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.removedNodes) {
      if (!(node instanceof HTMLElement) || !node.matches(backdrops) || node.dataset.leaving || !animationsEnabled()) continue;
      const host = record.target;
      if (!(host instanceof HTMLElement) || !host.isConnected) continue;
      node.dataset.leaving = "1";
      node.inert = true;
      for (const part of [node, ...node.querySelectorAll<HTMLElement>("[role], [aria-modal], [aria-label]")]) for (const name of ["role", "aria-modal", "aria-label", "aria-labelledby"]) part.removeAttribute(name);
      node.setAttribute("aria-hidden", "true");
      node.querySelectorAll<HTMLMediaElement>("video, audio").forEach((media) => media.pause());
      host.append(node);
      window.setTimeout(() => node.remove(), 210);
    }
  }).observe(document.body, { childList: true, subtree: true });
}
