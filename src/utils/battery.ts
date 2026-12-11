// The battery, on browsers that tell (Chrome and its relatives).
import { useSyncExternalStore } from "react";

type Battery = EventTarget & { level: number; charging: boolean };

let battery: Battery | null = null;
const listeners = new Set<() => void>();

/** True below the given percentage, unless the charger is in. */
export const batteryLow = (below: number) => Boolean(battery && !battery.charging && battery.level * 100 <= below);

export function watchBattery(onChange: () => void) {
  listeners.add(onChange);
  const tell = () => listeners.forEach((listener) => listener());
  (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.().then((found) => {
    battery = found;
    for (const name of ["levelchange", "chargingchange"]) found.addEventListener(name, tell);
    tell();
  }).catch(() => undefined);
}

/** The level in percent, or null where the browser does not tell. */
export function useBattery() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => battery && Math.round(battery.level * 100));
}
