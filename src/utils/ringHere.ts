// Settings › Devices › Ring for calls, for this device. Read from the account's device list.
import { api } from "../services/api";

let rings = true;
/** Whether incoming calls ring on this device. */
export const ringsHere = () => rings;
export async function checkRing() {
  try {
    const list = await api.devices();
    rings = list.devices.find((device) => device.current)?.calls ?? true;
  } catch { /* keep the last answer */ }
}
window.addEventListener("inchat:devices", () => void checkRing());
