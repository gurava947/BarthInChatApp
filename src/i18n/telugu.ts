import { te } from "./te";
import { teMore } from "./teMore";
import { teSealed } from "./teSealed";

/** te.ts wins when several files have the same sentence. */
export const telugu: Record<string, string> = { ...teSealed, ...teMore, ...te };
