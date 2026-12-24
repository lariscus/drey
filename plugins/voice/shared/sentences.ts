/** Cuts running Markdown into sentences, also while its end is still being written. */

const ABBREVIATIONS = new Set(
  'abs art bspw bzw ca dr evtl fig ggf hr inkl jr max min mind mio mr mrs ms mrd nr prof sog st str tel usw vgl vs zzgl etc approx dept est inc no'.split(' '),
);
const END = /([.!?…]+)["'”“»)\]*_]*(?=\s+(\S))/g;

/** `z. B.`, `e.g.`, `Dr.`, `3. Mai`: a dot that ends no sentence. A wrong *no* only joins two sentences. */
function endsNothing(before: string): boolean {
  const word = (/(\S+)$/.exec(before)?.[1] ?? '').replace(/^["'„“»«([*_]+/, '');
  return /^\d{1,2}$/.test(word) || /^(?:\p{L}\.)*\p{L}$/u.test(word) || ABBREVIATIONS.has(word.toLowerCase());
}

/** No link, no code span is open: a cut inside would leave its signs in two halves. */
function isClosed(text: string): boolean {
  const count = (sign: string): number => text.split(sign).length - 1;
  return count('`') % 2 === 0 && count('[') <= count(']') && !/\]\([^)]*$/.test(text);
}

export interface Sentences {
  /** Finished ones, still Markdown. */
  readonly whole: readonly string[];
  /** What follows the last of them. */
  readonly rest: string;
}

export function sentencesOf(text: string): Sentences {
  const whole: string[] = [];
  let from = 0;
  for (const match of text.matchAll(END)) {
    const end = match.index + match[0].length;
    const sentence = text.slice(from, end);
    const goesOn = /\p{Ll}/u.test(match[2]!) || (match[1] === '.' && endsNothing(text.slice(from, match.index)));
    if (!goesOn && isClosed(sentence)) {
      whole.push(sentence.trim());
      from = end;
    }
  }
  return { whole, rest: text.slice(from).trim() };
}
