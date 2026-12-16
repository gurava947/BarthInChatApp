// Settings › Devices › Ring for calls, for this device. Read from the account's device list.
import { api } from "../services/api";
import { afterStartup } from "../services/startup";

let rings = true;
/** Whether incoming calls ring on this device. */
export const ringsHere = () => rings;
/** `soon`: the first look when someone signs in, which can wait until the screen has its data. */
export async function checkRing(soon = false) {
  if (soon) await afterStartup();
  try {
    const list = await api.devices();
    rings = list.devices.find((device) => device.current)?.calls ?? true;
  } catch { /* keep the last answer */ }
}
window.addEventListener("inchat:devices", () => void checkRing());
