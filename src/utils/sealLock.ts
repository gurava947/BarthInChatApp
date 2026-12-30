// The lock in the top bar of a chat: what a tap on it does, and which "no" ends by itself.
import type { Chat } from "../types";

type Locked = Pick<Chat, "sealed" | "group">;
/** Either of two people; in a group its owner. Anyone in a group may turn it on where it has never been. */
export const maySwitch = ({ sealed, group }: Locked, me: string) => !group || group.ownerId === me || !(sealed?.on || sealed?.off);
/** An open lock turns encryption on at once; a closed one opens the small box, where turning it off is asked first. */
export const lockTap = (chat: Locked, me: string): "box" | "on" => chat.sealed?.on || !maySwitch(chat, me) ? "box" : "on";
/** Someone has not opened INChat with keys yet. It turns on by itself when they do, unless a person turned it off here. */
export const waitsForOthers = ({ sealed }: Locked, code: string) => !sealed?.off && (code === "no-devices" || code === "not_ready");
