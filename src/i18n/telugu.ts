import { te } from "./te";
import { teMore } from "./teMore";
import { teChats } from "./teChats";
import { teSealed } from "./teSealed";
import { teGet } from "./teGet";
import { teAdmin } from "./teAdmin";

/** te.ts wins when several files have the same sentence. */
export const telugu: Record<string, string> = { ...teAdmin, ...teGet, ...teChats, ...teSealed, ...teMore, ...te };
