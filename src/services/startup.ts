// What can wait until the first screen has its data. The server answers one request at a time, and every call it gets in the
// first seconds (the device list, the settings lists, the relay for calls, the live connection) puts the screen's own data
// behind it. These calls wait here and go once the screen has its data, or after four seconds at the latest.
let armedFor = "";
let released = true;
let release: () => void = () => undefined;
let opened: Promise<void> = Promise.resolve();
let timer = 0;

/** Starts holding the quiet calls back for this sign-in. */
export function armStartup(userId: string) {
  if (!released && armedFor === userId) return;
  armedFor = userId;
  released = false;
  window.clearTimeout(timer);
  opened = new Promise<void>((resolve) => { release = resolve; });
  timer = window.setTimeout(openStartup, 4000);
}

/** The screen has its data: the quiet calls may go. */
export function openStartup() {
  window.clearTimeout(timer);
  released = true;
  release();
}

/** Settles when the quiet calls may go (at once when nothing is held back). */
export const afterStartup = () => opened;
