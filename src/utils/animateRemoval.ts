import { dissolve } from "./dust";
import type { DeleteAnimation } from "./prefs";

/** Removes matching elements with the same effect used for chat messages, or with the one somebody else chose. Returns a function that undoes it. */
export function animateRemoval(selector: string, quiet = false, choice?: DeleteAnimation): Promise<() => void> {
  return dissolve(selector, choice, false, quiet);
}
