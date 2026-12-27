/**
 * Where the words of an errand end (ADR-0176): what closes something opened before them stays in the note, and so does what
 * no reader takes for words, a comment or a tag in HTML and the anchor of the line.
 */
import type { SyntaxNode, Tree } from '@lezer/common';

export interface Opening {
  readonly tree: Tree;
  /** The node the `!` stands in. */
  readonly node: SyntaxNode;
  readonly from: number;
  readonly wordsFrom: number;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly cell: SyntaxNode | null;
}

const TAGS: ReadonlySet<string> = new Set(['Comment', 'HTMLTag', 'ProcessingInstruction']);
const ANCHOR = /[ \t]\^[\w-]+[ \t\r]*$/;

/** The first sign after the words that closes what the `!` stands in: bold, a colour, the text of a link, a heading. */
function closing({ node, wordsFrom }: Opening): number {
  let first = Number.POSITIVE_INFINITY;
  for (let one: SyntaxNode | null = node; one !== null; one = one.parent) {
    for (let child = one.childAfter(wordsFrom); child !== null; child = child.nextSibling) {
      if (child.from >= wordsFrom && child.name.endsWith('Mark')) {
        first = Math.min(first, child.from);
        break;
      }
    }
  }
  return first;
}

function firstTag({ tree, wordsFrom, lineEnd }: Opening): number {
  let first = Number.POSITIVE_INFINITY;
  tree.iterate({
    from: wordsFrom,
    to: lineEnd,
    enter: ({ name, from }) => {
      if (from >= wordsFrom && TAGS.has(name)) {
        first = Math.min(first, from);
      }
    },
  });
  return first;
}

/** The end of a highlight that was opened before the errand; this grammar has no node for one. */
function highlightEnd(text: string, { from, wordsFrom, lineStart }: Opening): number {
  const opened = text.slice(lineStart, from).split('==').length % 2 === 0;
  const end = opened ? text.indexOf('==', wordsFrom) : -1;
  return end < 0 ? Number.POSITIVE_INFINITY : end;
}

/** Whether a parenthesis before the errand is still open where it stands. */
function inParentheses(text: string, from: number, to: number): boolean {
  let depth = 0;
  for (let at = from; at < to; at++) {
    depth = Math.max(0, depth + (text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0));
  }
  return depth > 0;
}

/** The end of the line or of the table's cell, or before it what closes: a parenthesis opened before the `!`, or a mark. */
export function endOf(text: string, at: Opening): number {
  const { from, wordsFrom, lineStart, lineEnd, cell } = at;
  const last = Math.min(lineEnd, cell?.to ?? lineEnd);
  const anchor = ANCHOR.exec(text.slice(wordsFrom, last));
  const end = Math.min(anchor === null ? last : wordsFrom + anchor.index, closing(at), firstTag(at), highlightEnd(text, at));
  if (!inParentheses(text, cell?.from ?? lineStart, from)) {
    return end;
  }
  let depth = 1;
  for (let one = wordsFrom; one < end; one++) {
    depth += text[one] === '(' ? 1 : text[one] === ')' ? -1 : 0;
    if (depth === 0) {
      return one;
    }
  }
  return end;
}
