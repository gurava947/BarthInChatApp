/** Where a chat was left: from when on its messages were drawn, and the message at the top with its distance from there. */
export type ChatPlace = { at: number; message: string; top: number };
const places = new Map<string, ChatPlace>();
let coming = "";

/** Kept when the chat goes off the screen; null when it stood at its newest message. */
export function keepPlace(chatId: string, place: ChatPlace | null) { if (place) places.set(chatId, place); else places.delete(chatId); }
/** The person goes back to this chat from a page opened in it, such as a reel. */
export function comeBackTo(chatId: string) { coming = chatId; }
/** The place to open the chat at. A chat opened from the list has none: it shows its newest message. */
export const placeOf = (chatId: string) => coming === chatId ? places.get(chatId) ?? null : null;
/** Whether the person is on the way back to a chat; the list beside it stands where it was too. */
export const isComing = () => coming !== "";
export function arrived() { coming = ""; }
