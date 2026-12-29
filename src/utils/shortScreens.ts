import { useEffect } from "react";
import rules from "../theme/short.css?inline";

let sheet: HTMLStyleElement | null = null;
let screens = 0;

/**
 * Turns on the rules for short screens (theme/short.css) while the sign-in or passcode screen is open. Chrome lays out
 * every line of text again each time a height rule starts or stops to apply, even in a sheet of its own; the phone's
 * keyboard changes the height. Off, the sheet has no rules to check, so the keyboard in a chat lays out only the chat.
 */
export function useShortScreenRules() {
  useEffect(() => {
    if (!sheet) {
      sheet = document.createElement("style");
      sheet.textContent = rules;
      document.head.append(sheet);
    }
    screens += 1;
    sheet.disabled = false;
    return () => {
      screens -= 1;
      if (!screens && sheet) sheet.disabled = true;
    };
  }, []);
}
