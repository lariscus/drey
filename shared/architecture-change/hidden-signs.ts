/** Signs nobody sees: zero-width ones, those that turn the direction, tag characters, controls. */
const HIDDEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]|(?!\t)\p{Cc}/gu;
/** Where they belong to an emoji: a variation, or the joint between two of them. */
const IN_EMOJI = /(?<=\p{Emoji})\uFE0F|(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})/gu;
/** So many are named. */
const SHOWN = 5;

/** The signs in some lines that cannot be seen, each with its line and code point; `at` is the index of the first line with one. */
export function hiddenSigns(lines: readonly string[]): { readonly at: number; readonly signs: string } | null {
  let first: number | null = null;
  let count = 0;
  const named: string[] = [];
  lines.forEach((line, at) => {
    for (const [sign] of line.replace(IN_EMOJI, '').matchAll(HIDDEN)) {
      first ??= at;
      if (count++ < SHOWN) {
        named.push(`U+${(sign.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')} in line ${at + 1} of the text`);
      }
    }
  });
  return first === null ? null : { at: first, signs: `${named.join(', ')}${count > SHOWN ? `, and ${count - SHOWN} more` : ''}` };
}
