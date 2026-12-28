// One formatter for each language: making one for each message is most of the cost of showing a time.
const clocks = new Map<string, Intl.DateTimeFormat>();
/** The time of day, written one way everywhere: on messages, on calls in a chat and in the lists. */
export function clockTime(at: Date | number, language = "en") {
  let clock = clocks.get(language);
  if (!clock) clocks.set(language, clock = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }));
  return clock.format(at);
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
