// The loudspeaker or the normal one (the earpiece, or a headset when one is connected). Browsers do this in one of two ways:
// some let a page choose where sound comes out; Chrome on Android moves the sound together with the microphone that is chosen.
export type Device = { kind: string; deviceId: string; label: string };
export type Routes = { by: "output" | "input"; loud: string; normal: string };

const loudName = /speaker ?phone|loud ?speaker/i;
const headsetName = /bluetooth|wired|usb|headphone|airpods|buds/i;
const earName = /earpiece|receiver/i;

/** The two ways out of this phone, or null when the browser does not tell them apart. Names are only there once the microphone is allowed. */
export function routesOf(devices: Device[], canChooseOutput: boolean): Routes | null {
  for (const by of canChooseOutput ? ["output", "input"] as const : ["input"] as const) {
    const list = devices.filter(({ kind, deviceId }) => kind === `audio${by}` && deviceId && deviceId !== "default" && deviceId !== "communications");
    const loud = list.find(({ label }) => loudName.test(label));
    const normal = list.find(({ label }) => headsetName.test(label)) ?? list.find(({ label }) => earName.test(label));
    if (loud && normal) return { by, loud: loud.deviceId, normal: normal.deviceId };
  }
  return null;
}

/** Where a call starts: a voice call at the ear, so that the microphone does not hear the other person again, and a video call out loud. */
export const startsLoud = (kind: "voice" | "video", kept: boolean | null) => kept ?? kind === "video";

const key = "inchat-loudspeaker";
/** What was chosen the last time for this kind of call; null when nothing was. */
export function lastChoice(kind: "voice" | "video"): boolean | null {
  try { const kept = localStorage.getItem(`${key}-${kind}`); return kept === null ? null : kept === "1"; } catch { return null; }
}
export function keepChoice(kind: "voice" | "video", loud: boolean) {
  try { localStorage.setItem(`${key}-${kind}`, loud ? "1" : "0"); } catch { /* not kept */ }
}
