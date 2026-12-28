/**
 * The sentences of a paragraph. One ends at `?`, or at `.` or `!` after a word of four letters, before a capital. After
 * a shorter word (`Dr.`, `z. B.`) that is not surely a whole one, a number or a longer abbreviation it goes on: a
 * sentence too many is still his words, half a one is not. A message without capitals stays in one piece. Pure.
 */
const WHOLE = 'uhr|tag|pia|gut|bin|ist|hat|tun|aus|mit|vor|ab|an|ten|two|six|one|day|now|out|off|all|you|it|me|up'
  .split('|')
  .flatMap((word) => [word, `${word[0]!.toUpperCase()}${word.slice(1)}`])
  .join('|');
const SENTENCE_END = new RegExp(`(?<=\\?\\)*|(?:\\p{L}{4}|(?<!\\p{L})(?:${WHOLE}))[.!]\\)*) (?=\\(?\\p{Lu})|(?<=\\?\\)*) `, 'u');
const ABBREVIATED = /(?:^|[^\p{L}])(?:prof|evtl|inkl|exkl|sept|dipl|approx|dept|corp|assoc|abschn|zzgl|vorm|nachm|mind|sogen|bspw|resp|univ|incl|excl|misc|temp)\.$/iu;

export function sentencesOf(paragraph: string): readonly string[] {
  const sentences: string[] = [];
  for (const part of paragraph.split(SENTENCE_END)) {
    const last = sentences.at(-1);
    if (last !== undefined && ABBREVIATED.test(last)) {
      sentences[sentences.length - 1] = `${last} ${part}`;
    } else {
      sentences.push(part);
    }
  }
  return sentences;
}
