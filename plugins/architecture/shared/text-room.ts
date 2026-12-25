/** How much room a text takes, estimated a little too large, so that nothing has to be cut off. */

/** Where a long name may go on in the next line: after a sign, and before a capital that begins a word. */
const BREAKS = /(?<=[/.\-_:])(?=[^/.\-_:])|(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u;

export const partsOf = (text: string): readonly string[] => text.split(BREAKS);

/** The widths of a character: of names in the text face, of code, of small text. */
export const CHAR = { name: 8.4, code: 7.3, small: 6.8 } as const;

export function linesOf(text: string, char: number, width: number): number {
  const most = Math.max(4, Math.floor(width / char));
  let [lines, used] = [1, 0];
  for (const part of partsOf(text).flatMap((word) => word.split(/(?<= )/))) {
    if (used > 0 && used + part.length > most) {
      lines += 1;
      used = 0;
    }
    lines += Math.floor((part.length - 1) / most);
    used = part.length > most ? part.length % most : used + part.length;
  }
  return lines;
}
