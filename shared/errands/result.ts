/**
 * What an errand may write (ADR-0176): text and links to pages its run opened, at its own place. A page the run read can
 * hold instructions, so this is checked here and not asked of the model. The refusals are for the model to act on.
 */
import { markdownTree } from '../markdown/tree';
import { withoutParts } from './addresses';
import { bodyTree, type FoundErrand } from './find';
import { problemInPlace } from './in-place';
import { findErrands } from './in-text';

export interface ErrandRun {
  readonly names: readonly string[];
  /** The pages the run opened, by `openedBy`. */
  readonly opened: ReadonlySet<string>;
  /** Whether it searched or read the web: then the result names its source. */
  readonly lookedUp: boolean;
}

export const RESULT_MAX_CHARS = 20_000;

const refuse = (why: string): { readonly problem: string } => ({ problem: `Error: ${why} Nothing was written.` });

const UNWANTED: readonly (readonly [RegExp, string])[] = [
  [/!\[/, 'the result holds an image or an embedded note, and an errand writes text only.'],
  [/<(?:[a-z/?]|!)/i, 'the result holds HTML or an address in angle brackets. Write plain text, and a link as [words](address).'],
  [/^\s*(?:[-*+]\s+|\d+[.)]\s+)*(?:`{3,}|~{3,})/m, 'the result holds a code block, and an errand writes text only.'],
  [/^\s*\[[^\]]+\]:/m, 'the result holds a link by reference. Write each link as [words](address).'],
  [/^---[ \t]*(?:\n|$)/, 'the result begins with a line of dashes.'],
];

function problemOf(result: string): string | null {
  if (result.length > RESULT_MAX_CHARS) {
    return `the result is longer than ${RESULT_MAX_CHARS} characters.`;
  }
  return UNWANTED.find(([pattern]) => pattern.test(result))?.[1] ?? null;
}

/** The result as it goes into its place: later lines stay in the list item, a table keeps its cells. */
function fitted(errand: FoundErrand, result: string): string {
  if (errand.cell) {
    // A pipe behind an even number of backslashes parts the row.
    return result.replace(/(\\*)\|/g, (whole, before: string) => (before.length % 2 === 0 ? `${before}\\|` : whole));
  }
  const indent = ' '.repeat(errand.line.slice(0, errand.at).replace(/\[[ xX]\]\s+$/, '').length);
  return result.split('\n').map((line, index) => (index === 0 || line === '' ? line : indent + line)).join('\n');
}

/** The note with the result in place of the errand, or why it does not go in. */
export function withResult(text: string, errand: FoundErrand, raw: string, run: ErrandRun): { readonly text: string } | { readonly problem: string } {
  const result = raw.replace(/\r\n?/g, '\n').trim();
  if (result === '') {
    return refuse('the result is empty.');
  }
  if (!errand.whole && result.includes('\n')) {
    return refuse('other text stands in the same line, so the result has to be one line.');
  }
  const problem = problemOf(result);
  if (problem !== null) {
    return refuse(problem);
  }
  const put = fitted(errand, withoutParts(result, markdownTree(result), run.opened));
  const after = text.slice(0, errand.from) + put + text.slice(errand.to);
  if (findErrands(after, run.names).some(({ from }) => from >= errand.from && from < errand.from + put.length) || findErrands(result, run.names).length > 0) {
    return refuse('the result holds an errand itself (an exclamation mark before your name). Leave it out.');
  }
  const inPlace = problemInPlace({
    text: after,
    tree: bodyTree(after, markdownTree),
    from: errand.from,
    to: errand.from + put.length,
    before: { text, tree: bodyTree(text, markdownTree) },
    cell: errand.cell,
    opened: run.opened,
    lookedUp: run.lookedUp,
  });
  return inPlace === null ? { text: after } : refuse(inPlace);
}
