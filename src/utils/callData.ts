// How much a call may use: the choice in Settings › Close friends and lists, and what this phone can carry.
import { ladder, lightRung, savingRung } from "../services/callLadder.ts";

/** "cellular": on mobile data, and on slow or data-saving connections. */
export type CallData = "never" | "cellular" | "always";
type Link = { saveData?: boolean; type?: string; effectiveType?: string } | undefined;

/**
 * A choice kept by any version. Up to 1.26 "mobile" was on for everyone without being asked for, and it held calls on 5G at
 * 240p, so it no longer counts; the same choice made since then is called "cellular".
 */
export const callDataOf = (kept: unknown): CallData => (kept === "always" || kept === "cellular" ? kept : "never");

export function savesData(choice: CallData, link: Link) {
  if (choice !== "cellular") return choice === "always";
  return Boolean(link && (link.saveData || link.type === "cellular" || /(^|-)(2g|3g)$/.test(link.effectiveType ?? "")));
}

/** The best picture and sound a call may climb to. The strength of the signal decides the rest (services/callLadder.ts). */
export const highestRung = ({ saving, weak }: { saving: boolean; weak: boolean }) => (saving ? savingRung : weak ? lightRung : ladder.length - 1);
