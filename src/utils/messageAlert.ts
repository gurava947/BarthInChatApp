// What a new message does on this device: a tone, a banner inside INChat, or a notification from the page.

export type AlertSituation = {
  /** The page is not on screen. */
  hidden: boolean;
  /** The page has the keyboard: the person is in INChat, not in a window beside it. */
  focused: boolean;
  /** The conversation the message belongs to is open. */
  chatOpen: boolean;
  /** The passcode screen is up. */
  locked: boolean;
  /** The server sends notifications to this device, and the phone or computer plays their sound. */
  pushOn: boolean;
  noticesAllowed: boolean;
  /** Settings › Message sound. */
  sound: boolean;
  /** An Android phone: its own notification is the only sign of a message, also while INChat is open. */
  onPhone?: boolean;
};

export function alertPlan({ hidden, focused, chatOpen, locked, pushOn, noticesAllowed, sound, onPhone = false }: AlertSituation) {
  // When the service worker stays quiet (public/service-worker.js decides the same), so that exactly one of the two shows and sounds.
  const here = !pushOn || (!hidden && (onPhone ? chatOpen : focused));
  const notice = hidden && noticesAllowed && !pushOn;
  return { tone: sound && here && !notice, banner: here && !hidden && !chatOpen && !locked, notice };
}
