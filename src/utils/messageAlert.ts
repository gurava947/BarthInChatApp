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
};

export function alertPlan({ hidden, focused, chatOpen, locked, pushOn, noticesAllowed, sound }: AlertSituation) {
  // The service worker stays quiet only for a page that is visible and focused (public/service-worker.js), so exactly one of the two makes a sound.
  const here = !hidden && focused;
  const notice = hidden && noticesAllowed && !pushOn;
  return { tone: sound && (here || (!pushOn && !notice)), banner: !hidden && !chatOpen && !locked, notice };
}
