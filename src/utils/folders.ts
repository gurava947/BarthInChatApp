// What belongs to a chat folder: whole kinds of chats, chats picked by hand, and chats kept out.
import type { Chat } from "../types";
import type { ChatFolder } from "./prefs";

export const folderKinds = [["people", "All people"], ["groups", "All groups"], ["unread", "Unread chats"]] as const;
export type FolderKind = typeof folderKinds[number][0];
export const folderIcons = ["folder", "user", "group", "heart", "star", "bookmark", "bell", "chat"] as const;

const isKind = (kind: FolderKind, chat: Chat) => kind === "unread" ? (chat.unread ?? 0) > 0 : kind === "groups" ? chat.group?.kind === "group" : !chat.group;
const byKind = (folder: ChatFolder, chat: Chat) => Boolean(folder.kinds?.some((kind) => isKind(kind, chat)));

export const inFolder = (folder: ChatFolder, chat: Chat) =>
  folder.chatIds.includes(chat.id) || byKind(folder, chat) && !folder.without?.includes(chat.id);

/** The folder with these chats put in. */
export const putIn = (folder: ChatFolder, ids: string[]): ChatFolder =>
  ({ ...folder, chatIds: [...new Set([...folder.chatIds, ...ids])], without: folder.without?.filter((id) => !ids.includes(id)) });

/** The folder without this chat, which stays out even if a whole kind is in. */
export const takeOut = (folder: ChatFolder, id: string): ChatFolder =>
  ({ ...folder, chatIds: folder.chatIds.filter((other) => other !== id), without: folder.kinds?.length ? [...new Set([...folder.without ?? [], id])] : folder.without });
