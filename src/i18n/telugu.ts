import { te } from "./te";
import { teMore } from "./teMore";
import { teChats } from "./teChats";
import { teSealed } from "./teSealed";

/** te.ts wins when several files have the same sentence. */
export const telugu: Record<string, string> = { ...teChats, ...teSealed, ...teMore, ...te };
