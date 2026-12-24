/**
 * req-973: the deterministic half of the plain-writing rule (`PLAIN_WRITING`,
 * `packages/workspace/src/prompts/plain-writing.ts`). It counts what the rule bans and can be counted without a
 * model: an em dash, a spaced en dash or a spaced hyphen used as a sentence break, and a short literal list of
 * opener and closer phrases in English and German. Quoted text passes: a code span, a fence, a blockquote, and a
 * quotation (a pair of quotation marks, single ones included, on one line whose opening mark follows the start of a
 * line, a space or a bracket). A range passes: digits on both sides (3–5, 3 - 5), an en dash between two single
 * capitalised words or dates (Mo – Fr, Januar – März, 1.3. – 5.3.), a hyphen between two single letters or
 * numbers (x - y). A table cell that is only a dash passes, so does a list bullet. An opener counts only where a paragraph starts, a closer only in the text's
 * last sentence, both as whole words. No fuzzy matching, no rewriting: it reports, it never changes a text
 * (`specs/decisions.md`). Pure: text in, findings out.
 */

export interface PlainWritingFinding {
  readonly kind: 'dash' | 'filler';
  /** The dash as found, or the filler phrase from the list. */
  readonly text: string;
}

/** Filler a paragraph opens with, lower case, straight apostrophes. Literal phrases only. */
export const OPENER_PHRASES: readonly string[] = [
  'great question',
  'good question',
  "i'd be happy to",
  "here's a breakdown",
  'in summary',
  'in conclusion',
  'to sum up',
  'gute frage',
  'gerne helfe ich',
  'zusammenfassend',
  'zusammengefasst',
];

/** Filler a text closes with, lower case, straight apostrophes. Literal phrases only. */
export const CLOSER_PHRASES: readonly string[] = [
  'happy to help',
  'hope this helps',
  'let me know if',
  'feel free to',
  'ich hoffe, das hilft',
  'ich hoffe das hilft',
  'sag gerne bescheid',
  'melde dich gerne',
];

/** Before an opening quotation mark: the start of a line, a space or a bracket. After a closing one: the end, a space, punctuation or a bracket. */
const OPEN = String.raw`(?<=^|[\s([{])`;
const CLOSE = String.raw`(?=$|[\s.,;:!?)\]}])`;
const quotation = (open: string, body: string, close: string): RegExp => new RegExp(`${OPEN}${open}${body}${close}${CLOSE}`, 'gmu');

/** What is quoted, not written, in the order it is blanked: fences, code spans, blockquote lines, then quotations. */
const QUOTED: readonly RegExp[] = [
  /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm,
  /`[^`\n]*`/g,
  /^[ \t]*>[^\n]*$/gm,
  quotation('"', '[^"\\n]*', '"'),
  quotation('“', '[^”\\n]*', '”'),
  quotation('„', '[^“”\\n]*', '[“”]'),
  quotation('»', '[^«\\n]*', '«'),
  quotation('«', '[^»\\n]*', '»'),
  quotation('‘', '[^’\\n]*', '’'),
  quotation("'", "[^'\\n]*", "'"),
];

/** A range or a cell, never a break: digits on both sides, two short words on both sides, a table cell that is only a dash. */
const NOT_A_BREAK: readonly RegExp[] = [
  /\d[ \t]*[–-][ \t]*\d/g,
  /(?<![\p{L}\p{N}])(?:\p{Lu}\p{L}*|\p{N}[\p{N}./]*)[ \t]+–[ \t]+(?:\p{Lu}\p{L}*|\p{N}[\p{N}./]*)(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])(?:\p{L}|\p{N}+)[ \t]+-[ \t]+(?:\p{L}|\p{N}+)(?![\p{L}\p{N}])/gu,
  /(?<=\|)[ \t]*[—–-][ \t]*(?=\|)/g,
];
const LIST_BULLET = /^[ \t]*[-*+][ \t]/gm;
const EM_DASH = /—/g;
const SPACED_EN_DASH = /(?<=\s)–(?=\s)/g;
const SPACED_HYPHEN = /(?<=\S)[ \t]+-[ \t]+(?=\S)/g;

/** The text with everything quoted blanked out, so only the writer's own prose is left. */
export function ownProse(text: string): string {
  return QUOTED.reduce((rest, pattern) => rest.replace(pattern, ' '), text);
}

function dashesOf(prose: string): string[] {
  const rest = [...NOT_A_BREAK, LIST_BULLET].reduce((text, pattern) => text.replace(pattern, ' '), prose);
  return [...(rest.match(EM_DASH) ?? []), ...(rest.match(SPACED_EN_DASH) ?? []), ...(rest.match(SPACED_HYPHEN) ?? []).map(() => '-')];
}

const phrased = (text: string): string => text.toLowerCase().replace(/[‘’]/g, "'");
const escaped = (phrase: string): string => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordAt = (phrase: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(phrase)}(?![\\p{L}\\p{N}])`, 'u');

/** The paragraphs' openings, after any list bullet or heading mark. */
function paragraphStarts(prose: string): string[] {
  return prose
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim().replace(/^(?:[-*+][ \t]+|#+[ \t]+)/, ''))
    .filter((start) => start !== '');
}

/** The text's last sentence: what follows the last sentence end before its final characters. */
function lastSentence(prose: string): string {
  const text = prose.trim();
  const ends = [...text.slice(0, -1).matchAll(/[.!?](?=\s)/g)];
  return ends.length === 0 ? text : text.slice(ends[ends.length - 1]!.index + 1);
}

function fillersOf(prose: string): string[] {
  const starts = paragraphStarts(phrased(prose));
  const openers = OPENER_PHRASES.filter((phrase) => starts.some((start) => new RegExp(`^${escaped(phrase)}(?![\\p{L}\\p{N}])`, 'u').test(start)));
  const ending = phrased(lastSentence(prose));
  const closers = CLOSER_PHRASES.filter((phrase) => wordAt(phrase).test(ending));
  return [...openers, ...closers];
}

/** Every sentence dash and every filler phrase in `text`, in that order. */
export function plainWritingFindings(text: string): PlainWritingFinding[] {
  const prose = ownProse(text);
  return [
    ...dashesOf(prose).map((dash): PlainWritingFinding => ({ kind: 'dash', text: dash })),
    ...fillersOf(prose).map((phrase): PlainWritingFinding => ({ kind: 'filler', text: phrase })),
  ];
}

/** The findings as one line for a check's reason; null when there are none. */
export function plainWritingVerdict(text: string): string | null {
  const findings = plainWritingFindings(text);
  if (findings.length === 0) {
    return null;
  }
  const dashes = findings.filter((finding) => finding.kind === 'dash').length;
  const fillers = findings.filter((finding) => finding.kind === 'filler').map((finding) => `"${finding.text}"`);
  return [...(dashes > 0 ? [`${dashes} sentence dash${dashes === 1 ? '' : 'es'}`] : []), ...(fillers.length > 0 ? [`filler ${fillers.join(', ')}`] : [])].join('; ');
}
