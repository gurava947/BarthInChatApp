import { te } from "./te";
import { teMore } from "./teMore";
import { teChats } from "./teChats";
import { teSealed } from "./teSealed";
import { teGet } from "./teGet";

/** te.ts wins when several files have the same sentence. */
export const telugu: Record<string, string> = { ...teGet, ...teChats, ...teSealed, ...teMore, ...te };
