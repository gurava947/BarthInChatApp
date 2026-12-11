/** Turns what someone typed into a handle: no spaces, no leading "@", lower case, only letters, digits, "." and "_". */
export function cleanUsername(value: string) {
  return value.trim().replace(/^@+/, "").replace(/\s+/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}._]/gu, "").slice(0, 30);
}

/** The "@name" shown under a person's name. */
export const handle = (person: { username?: string }) => person.username ? `@${person.username}` : "";
