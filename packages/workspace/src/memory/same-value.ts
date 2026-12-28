/**
 * Whether a sentence of the owner clearly says the same as an older line with another value: "the acceptance is on 29
 * January now" to "The acceptance is on 15 January". Only then may it take that line's place without a click, for a line
 * too many does less harm than a lost rule of his. Pure.
 */
import { foldText } from '../../../../shared/section-search/fold';
import { CORRECTS, telling } from './memory-words';
import { wordsIn } from './own-words/word-match';

const setOf = (words: string): ReadonlySet<string> => new Set(words.split(' '));

const MONTH = '(?:jan(?:uar|uary)?|feb(?:ruar|ruary)?|marz|march|apr(?:il)?|mai|may|jun[ie]?|jul[iy]?|aug(?:ust)?|sep(?:t|tember)?|o[ck]t(?:ober)?|nov(?:ember)?|de[cz](?:ember)?)';
const UNIT = '(?:%|€|°c?|grad|degrees?|prozent|percent|euros?|cent|sekunden?|seconds?|minuten?|minutes?|stunden?|hours?|tagen?|days?|wochen?|weeks?|monaten?|months?|jahren?|years?|kg|gramm|km|meter|mm|cm|liter|personen|people|stuck|pieces)';
/** What a correction may change, by kind; the first that fits takes its words. */
const KINDS: readonly (readonly [string, RegExp])[] = [
  ['date', new RegExp(`(?<!\\d)(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\d{1,2}\\.(?:\\d{4}|\\d{2})?|\\d{1,2}(?:\\.|st|nd|rd|th)? ?${MONTH}(?!\\p{L})(?:,? \\d{4})?|(?<!\\p{L})${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)`, 'gu')],
  ['time', /(?<!\d)(?:\d{1,2}:\d{2}(?: uhr)?|\d{1,2}(?:\.\d{2})? ?(?:uhr|am|pm)(?!\p{L}))|(?<!\p{L})(?:um|at) \d{1,2}(?![.,:]?\d)/gu],
  ['day', /(?<!\p{L})(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?(?!\p{L})/gu],
  ['amount', new RegExp(`(?<![\\d.,])\\d+(?:[.,]\\d+)? ?${UNIT}(?!\\p{L})`, 'gu')],
  ['number', /\p{L}*\d[\p{L}\d.,-]*/gu],
];

interface Said {
  readonly values: readonly { readonly kind: string; readonly value: string }[];
  /** What is left without them. */
  readonly rest: readonly string[];
}

function saidIn(text: string): Said {
  let rest = foldText(text);
  const values: { kind: string; value: string }[] = [];
  for (const [kind, form] of KINDS) {
    rest = rest.replace(form, (value) => {
      values.push({ kind: kind === 'amount' ? value.replace(/[\d.,\s]+/, '') : kind, value: value.replace(/[.,\s]+/g, ' ').trim() });
      return ' ';
    });
  }
  return { values, rest: wordsIn(rest) };
}

/** With one of these the sentence adds, narrows or leaves open, so the old line may hold beside it. */
const BESIDE = setOf('auch also too zusatzlich ausserdem additionally noch still nur only ausser except aber but wenn falls if unless manchmal sometimes meist meistens mostly oder or vielleicht maybe diesmal ausnahmsweise');
const NO = /^(?:nicht|nie|niemals|nimmer|kein\p{L}*|ohne|not|never|no|without|cannot|\p{L}+nt)$/u;
const LIMITS = setOf('vor nach ab bis seit uber unter zwischen before after from until till since over under between');
const PERSONS: ReadonlyMap<string, string> = new Map([['ich', 'i'], ['i', 'i'], ['wir', 'we'], ['we', 'we'], ['er', 'he'], ['he', 'he'], ['sie', 'she'], ['she', 'she'], ['they', 'she'], ['du', 'you'], ['you', 'you'], ['ihr', 'you']]);

const limits = (words: readonly string[]): string => [...new Set(words.filter((word) => LIMITS.has(word)))].sort().join(' ');
const denies = (words: readonly string[]): boolean => words.some((word) => NO.test(word));
const persons = (words: readonly string[]): string => [...new Set(words.flatMap((word) => PERSONS.get(word) ?? []))].sort().join(' ');

/** The same word but for its ending. A slip is no such thing here: Anna is not Hanna. */
export function sameWord(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short === long || (short.length >= 4 && long.startsWith(short) && /^(?:e|n|s|en|er|es|em)$/.test(long.slice(short.length)));
}

const allIn = (words: readonly string[], others: readonly string[]): boolean => words.every((word) => others.some((other) => sameWord(word, other)));

const subject = (words: readonly string[]): readonly string[] => telling(words.join(' ')).filter((word) => !CORRECTS.has(word) && !NO.test(word) && !LIMITS.has(word));

/** The parts of a sentence between its commas; the point of "29. January" and the colon of "10:30" part nothing. */
export const clausesOf = (sentence: string): readonly string[] => sentence.split(/[,;!?\n]+|:(?!\d)|(?<=\p{L}{3})\.(?=\s|$)/u).filter((part) => part.trim() !== '');

/** Of the clause and the old line: the same denial, the same limits, and nobody else is meant. */
const sameSense = (part: readonly string[], old: readonly string[]): boolean =>
  denies(part) === denies(old) && limits(part) === limits(old) && ['', persons(old)].includes(persons(part));

/** Every telling word of the clause stands in the old line, and every one of the old line somewhere in the sentence. */
function sameSubject(part: readonly string[], old: readonly string[], whole: readonly string[]): boolean {
  const about = subject(part);
  return about.length > 0 && allIn(about, old) && allIn(subject(old), whole);
}

/** The one value of the old line's kind that the clause gives beside no loose number; undefined: not one. */
function newValue({ values }: Said, kind: string): string | undefined {
  const same = values.filter((one) => one.kind === kind);
  return same.length === 1 && !values.some((one) => one.kind === 'number') ? same[0]!.value : undefined;
}

export function saysAnotherValue(sentence: string, older: string): boolean {
  const old = saidIn(older);
  const [was, more] = old.values;
  if (was === undefined || more !== undefined || was.kind === 'number') {
    return false;
  }
  const whole = saidIn(sentence).rest;
  const parts = clausesOf(sentence).map(saidIn).filter(({ values }) => values.some(({ kind }) => kind === was.kind));
  const [part] = parts;
  if (part === undefined || parts.length !== 1 || whole.some((word) => BESIDE.has(word) && !old.rest.includes(word))) {
    return false;
  }
  const is = newValue(part, was.kind);
  return is !== undefined && is !== was.value && part.rest.some((word) => CORRECTS.has(word)) && sameSense(part.rest, old.rest) && sameSubject(part.rest, old.rest, whole);
}
