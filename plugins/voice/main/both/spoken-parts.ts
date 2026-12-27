/** A text as parts the program takes: it refuses one that is longer than 4,000 bytes. */
export const PART_BYTES = 4_000;

const ENDS = [/[.!?…]["'”“»)\]]*\s+/g, /[;:,–]\s+/g, /\s+/g];

/** The most of `text` that fits, in UTF-16 units; it never cuts a character. */
function fitting(text: string, limit: number): number {
  let bytes = 0;
  let units = 0;
  for (const character of text) {
    bytes += Buffer.byteLength(character);
    if (bytes > limit) {
      break;
    }
    units += character.length;
  }
  return units;
}

/** Cut behind a sentence, else behind a comma, else between words, else where it is full. */
export function spokenParts(text: string, limit = PART_BYTES): readonly string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (Buffer.byteLength(rest) > limit) {
    const full = fitting(rest, limit);
    const room = rest.slice(0, /\s/.test(rest[full]!) ? full + 1 : full);
    const ends = ENDS.map((end) => [...room.matchAll(end)].at(-1)).find((match) => match !== undefined);
    const cut = ends === undefined ? room.length : ends.index + ends[0].length;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return [...parts, rest].filter((part) => part !== '');
}
