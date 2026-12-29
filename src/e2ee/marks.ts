// When a chat was encrypted. Its marks are numbers of messages: after the first one the chat was encrypted, after the second
// plain, after the third encrypted again, and so on. An odd number of marks means that it is encrypted now.
// A chat that this device knows to be encrypted without knowing since when has one endless mark.
export type Marks = number[];

export const isOn = (marks: Marks) => marks.length % 2 === 1;
/** Whether what stands in the chat under this number has to be sealed. */
export const sealedAt = (marks: Marks, id: number) => marks.filter((mark) => mark < id).length % 2 === 1;
/** Up to 1.31.0 a device kept only the number after which a chat was encrypted. */
export const marksIn = (value: unknown): Marks => typeof value === "number" ? [value] : Array.isArray(value) ? value.filter((mark) => typeof mark === "number") : [];

const ends = (marks: Marks) => marks.filter((_, place) => place % 2 === 1);
const starts = (marks: Marks) => marks.filter((_, place) => place % 2 === 0);
/**
 * What this device knows, with what the server says now. A chat may be said to be encrypted by anybody, but it ends only
 * where this device knew it before or `proven` says that somebody in the chat wrote so in a sealed message.
 */
export function joinMarks(mine: Marks, said: Marks, proven: (id: number) => boolean, turnedOn: number[] = []): Marks {
  const first = Math.min(...mine.slice(0, 1), ...said.slice(0, 1));
  if (first === Infinity) return [];
  const known = new Set(ends(mine));
  const turns = [
    ...[...new Set([...known, ...ends(said).filter((id) => proven(id))])].map((id) => ({ id, on: false })),
    ...[...new Set([...starts(mine), ...starts(said), ...turnedOn])].map((id) => ({ id, on: true })),
  ].filter(({ id }) => Number.isFinite(id)).sort((one, other) => one.id - other.id || Number(one.on) - Number(other.on));
  const marks = [first];
  for (const { id, on } of turns) if (on !== isOn(marks) && id >= marks[marks.length - 1]) marks.push(id);
  return marks;
}
