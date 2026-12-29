import { dissolve } from "./dust";

/** Removes matching elements with the same particle effect used for chat messages. Returns a function that undoes it. */
export function animateRemoval(selector: string, quiet = false): Promise<() => void> {
  return dissolve(selector, undefined, false, quiet);
}
