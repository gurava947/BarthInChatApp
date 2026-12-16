// Photos and videos their sender marked 18+: who can mark them, and who sees them blurred.
import type { MediaFile, Message } from "../types";
import { getPrefs } from "./prefs";

/** A photo or a video, as opposed to a sticker, a round video, a voice message or a document. */
export const isVisualFile = (file: MediaFile) => /^(image|video)\//.test(file.mimeType) && !/^(sticker|videonote)-/.test(file.name);

/** Whether a message holds a photo or a video that its own sender can mark. */
export const canMarkAdult = (message: Message) => message.author === "me" && message.payload?.kind === "media" && message.payload.files.some(isVisualFile);

/** Whether someone else's marked photos and videos stay blurred: until the viewer taps (shown) or turns Show 18+ content on. */
export const isCovered = (message: Message, shown = false) => Boolean(message.adult) && message.author === "them" && !shown && !getPrefs().showAdult;
