// What each person may do in a group. The server decides (groups.mjs); this only keeps the screen from offering what would be refused.
import type { Chat } from "../types";

type Group = Chat["group"];
export type GroupRight = "info" | "add" | "remove" | "delete" | "rules";
export type GroupRules = { write: "everyone" | "admins"; media: "everyone" | "admins"; add: "everyone" | "admins" };

const memberOf = (group: Group, userId: string) => group?.members.find((member) => member.id === userId);
/** The owner may do everything, an admin what they were given; adding people may be open to everyone. */
export const mayIn = (group: Group, userId: string, right: GroupRight) => group?.kind === "group"
  && (group.ownerId === userId || Boolean(memberOf(group, userId)?.admin?.includes(right)) || right === "add" && group.rules?.add === "everyone" && Boolean(memberOf(group, userId)));
const leads = (group: Group, userId: string) => group?.ownerId === userId || Boolean(memberOf(group, userId)?.admin);
export const mayWrite = (group: Group, userId: string) => group?.kind !== "group" || group.rules?.write !== "admins" || leads(group, userId);
export const maySendFiles = (group: Group, userId: string) => mayWrite(group, userId) && (group?.kind !== "group" || group.rules?.media !== "admins" || leads(group, userId));
