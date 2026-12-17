// How big a photo, video or file may be to load by itself, for each kind of network (Settings › Data and storage › Auto-download media).
import { autoDownloadDefaults, type AutoDownload } from "./prefs";
import { networkNow, type Network } from "./dataUsage";

export const downloadKinds = [["photos", "Photos", "image"], ["videos", "Videos", "movie"], ["files", "Files and voice messages", "document"]] as const;
export type DownloadKind = typeof downloadKinds[number][0];
export const downloadNetworks: readonly (readonly [Network, string])[] = [["mobile", "Using mobile data"], ["wifi", "Using Wi-Fi"], ["roaming", "When roaming"]];
/** Sizes to choose from, in megabytes: 0 never loads by itself, -1 has no limit. */
export const sizeChoices: readonly (readonly [number, string])[] = [[0, "Off"], [1, "Up to 1 MB"], [5, "Up to 5 MB"], [20, "Up to 20 MB"], [100, "Up to 100 MB"], [-1, "Any size"]];

/** The largest size, in megabytes, that loads by itself. */
export const limitFor = (saved: Partial<AutoDownload> | undefined, network: Network, kind: DownloadKind) => saved?.[network]?.[kind] ?? autoDownloadDefaults[network][kind];

/** Whether a file of this size loads by itself on the network now; false means "tap to load". */
export function loadsByItself(saved: Partial<AutoDownload> | undefined, kind: DownloadKind, bytes: number, network: Network = networkNow()) {
  const limit = limitFor(saved, network, kind);
  return limit < 0 || (limit > 0 && bytes <= limit * 1_048_576);
}

/** One line for a network: what loads by itself. */
export function summaryOf(saved: Partial<AutoDownload> | undefined, network: Network) {
  const name = (kind: DownloadKind, label: string) => { const limit = limitFor(saved, network, kind); return limit === 0 ? `${label} off` : limit < 0 ? `${label} any size` : `${label} up to ${limit} MB`; };
  return `${name("photos", "Photos")}, ${name("videos", "videos")}, ${name("files", "files")}`;
}
