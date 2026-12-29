// The choices INChat keeps on this device, read and written without the rest of the app. The install page (src/get/main.ts)
// uses them, so day or night and the language chosen there are the app's choice too. public/get/boot.js reads them first.
export const prefsKey = "inchat-prefs";
/** Changes made here that the account has not had yet, and when each was made (src/utils/prefs.ts). */
export const unsavedKey = "inchat-prefs-unsaved";

type Kept = { themeMode?: string; language?: string; colorTheme?: string; highContrast?: boolean };

export function keptPrefs(): Kept {
  try { return JSON.parse(localStorage.getItem(prefsKey) ?? "{}") as Kept; } catch { return {}; }
}

export function keepPrefs(update: Kept) {
  try {
    localStorage.setItem(prefsKey, JSON.stringify({ ...keptPrefs(), ...update }));
    // With a sign-in kept here, the app sends the change to the account the next time it opens.
    if (!Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key))) return;
    const unsaved = JSON.parse(localStorage.getItem(unsavedKey) ?? "{}") as Record<string, number>;
    for (const key of Object.keys(update)) unsaved[key] = Date.now();
    localStorage.setItem(unsavedKey, JSON.stringify(unsaved));
  } catch {
    // A private window keeps nothing.
  }
}
