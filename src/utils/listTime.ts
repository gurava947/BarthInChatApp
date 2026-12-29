// One formatter for each language: making one for each message is most of the cost of showing a time.
const clocks = new Map<string, Intl.DateTimeFormat>();
/** The time of day, written one way everywhere: on messages, on calls in a chat and in the lists. */
export function clockTime(at: Date | number, language = "en") {
  if (Number.isNaN(Number(at))) return "";
  let clock = clocks.get(language);
  if (!clock) clocks.set(language, clock = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }));
  return clock.format(at);
}

// An English device keeps its own order of day and month; a device set to another language gets plain English.
const english = /^en\b/.test(new Intl.DateTimeFormat().resolvedOptions().locale) ? undefined : "en";

/** A date with its month and day words in the app's language. */
export function dateText(at: Date, options: Intl.DateTimeFormatOptions, language = "en") {
  return at.toLocaleDateString(language === "en" ? english : language, options);
}

/** A day and its time, for the lines that need both. The time reads as it does on a message. */
export function dayAndTime(at: Date | number, day: Intl.DateTimeFormatOptions, language = "en") {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : `${dateText(date, day, language)}, ${clockTime(date, language)}`;
}

/** The short time in a list: the hour today, "Yesterday", or the date. It is made on the phone, because the server is in another time zone. */
export function listTime(iso: string | null | undefined, language = "en", now = new Date(), yesterday = "Yesterday") {
  const date = new Date(iso ?? "");
  if (Number.isNaN(date.getTime())) return "";
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  // Rounded, so that a day of 23 or 25 hours still counts as one.
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return clockTime(date, language);
  if (days === 1) return yesterday;
  return new Intl.DateTimeFormat(language, { month: "short", day: "numeric", ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(date);
}
