/**
 * When a memory line counts as used (req-542). Every line rides every turn, so riding
 * says nothing; a line is used in a turn when the owner's message or Pia's reply speaks of it: they share at
 * least two of its content words, or half of them when the lesson has fewer than four. Deterministic, no
 * model: the manifest records the lines a turn used, and a line no turn uses for long comes back on the
 * standing card as *keep or drop?*.
 */

/** Content words are at least this long; shorter words are mostly grammar. */
const MIN_WORD = 4;

/** Common English and German words of that length that say nothing about a lesson. */
const STOP = new Set(
  [
    'about after again also always because before being both could does done each even every from have here into just like more most much must never only other over same should some such than that their them then there these they this those very what when where which while will with would your',
    'aber alle auch bitte dann dass denn diese dieser doch eine einem einen einer immer jetzt kann mehr mich mit nach nicht noch oder schon sein sich sind soll über und unter vom von wenn werden wieder wird zum zur',
  ]
    .join(' ')
    .split(' '),
);

/** The lesson's content words, lower case, each once. */
export function contentWordsOf(text: string): ReadonlySet<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? [];
  return new Set(words.filter((word) => word.length >= MIN_WORD && !STOP.has(word)));
}

/** True when `text` speaks of the lesson whose content words are `lesson`. */
export function speaksOf(lesson: ReadonlySet<string>, text: ReadonlySet<string>): boolean {
  if (lesson.size === 0) return false;
  let shared = 0;
  for (const word of lesson) {
    if (text.has(word)) shared++;
  }
  return shared >= Math.min(2, Math.ceil(lesson.size / 2));
}

/** The keys of the lessons the texts speak of. */
export function usedKeys(lessons: readonly { readonly key: string; readonly lesson: string }[], texts: readonly string[]): readonly string[] {
  const said = contentWordsOf(texts.join('\n'));
  return lessons.filter((entry) => speaksOf(contentWordsOf(entry.lesson), said)).map((entry) => entry.key);
}
