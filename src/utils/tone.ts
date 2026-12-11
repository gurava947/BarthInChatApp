/** A person's or group's colour, the same everywhere in the app: one of eight, or the theme's own for Saved Messages. */
export function toneOf(id: string) {
  if (id.startsWith("saved-")) return "saved";
  let sum = 7;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return String(sum % 8);
}
