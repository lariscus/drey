/**
 * Errands in a note (ADR-0176): `!name` and words for the Assistant, found by a fixed rule and never by a model. What is
 * found here is text of the note: it starts nothing until the owner presses it. The window draws by this rule, and the
 * main process judges a start and a write by it, so what he pressed and what is done are the same.
 */
import type { SyntaxNode, Tree } from '@lezer/common';
import { GFM, type MarkdownParser, parser } from '@lezer/markdown';
import { frontmatterEnd } from '../frontmatter-end';
import { linkGrammar } from '../markdown/link-grammar';

export interface FoundErrand {
  /** From the `!` to the end of the words: what a result replaces. */
  readonly from: number;
  readonly nameTo: number;
  readonly to: number;
  /** The words for the Assistant, as they stand. */
  readonly words: string;
  /** Counted from 1. */
  readonly lineNumber: number;
  /** The whole line it stands in, and where in it. */
  readonly line: string;
  readonly at: number;
  /** Nothing else stands in its line but a list mark, a box or space: then a result may have several lines. */
  readonly whole: boolean;
  /** It stands in a table's cell. */
  readonly cell: boolean;
}

/** The word that always works, whatever name was chosen. */
const SHIPPED = 'assistant';

/** The names an errand can call, longest first: the shipped word, the name in force and the one the owner chose. */
export function errandNames(inForce: string, chosen: string): readonly string[] {
  const names = [SHIPPED, inForce, chosen].map((name) => name.replace(/\s+/g, '').toLowerCase()).filter((name) => name !== '');
  return [...new Set(names)].sort((a, b) => b.length - a.length);
}

let grammar: MarkdownParser | null = null;

/** The text as the editor's own grammar sees it. */
export function markdownTree(text: string): Tree {
  grammar ??= parser.configure([GFM, ...linkGrammar]);
  return grammar.parse(text);
}

/** Where a `!name` is no errand: code, quotes, HTML and the parts of a link nobody reads. */
const CLOSED: ReadonlySet<string> = new Set([
  'Blockquote', 'FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'Comment', 'CommentBlock',
  'ProcessingInstruction', 'ProcessingInstructionBlock', 'URL', 'LinkTitle', 'LinkLabel', 'LinkReference', 'Autolink', 'MathBlock',
]);

const LIST_MARK = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?$/;

function callsOf(names: readonly string[]): RegExp {
  const all = names.map((name) => name.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}\\\\!])!(?:${all})(?=[ \\t:,])`, 'giu');
}

/** The node an offset stands in, or null where no errand can stand. */
function openAt(tree: Tree, offset: number): SyntaxNode | null {
  const node = tree.resolveInner(offset, 1);
  for (let one: SyntaxNode | null = node; one !== null; one = one.parent) {
    if (CLOSED.has(one.name)) {
      return null;
    }
  }
  return node;
}

function cellOf(node: SyntaxNode): SyntaxNode | null {
  let cell: SyntaxNode | null = node;
  while (cell !== null && cell.name !== 'TableCell') {
    cell = cell.parent;
  }
  return cell;
}

/** Where the words end: the closing parenthesis of one right before the `!`, the end of a table's cell, else the line's. */
function endOf(text: string, { from, wordsFrom, lineEnd, cell }: { from: number; wordsFrom: number; lineEnd: number; cell: SyntaxNode | null }): number {
  const end = Math.min(lineEnd, cell?.to ?? lineEnd);
  if (text[from - 1] !== '(') {
    return end;
  }
  let depth = 1;
  for (let at = wordsFrom; at < end; at++) {
    depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
    if (depth === 0) {
      return at;
    }
  }
  return end;
}

/** The errands of a note in their order, at most one in a line: the next one shows once the first is done. */
export function findErrands(text: string, names: readonly string[]): readonly FoundErrand[] {
  const calls = callsOf(names);
  const hits = text.includes('!') ? [...text.matchAll(calls)] : [];
  if (hits.length === 0) {
    return [];
  }
  const body = frontmatterEnd(text);
  // The frontmatter is no Markdown: read as such, its last line would be a heading.
  const tree = markdownTree(text.slice(0, body).replace(/[^\n]/g, ' ') + text.slice(body));
  const found: FoundErrand[] = [];
  let [lineNumber, counted, lastLine] = [1, 0, -1];
  for (const hit of hits) {
    const from = hit.index;
    const node = from < body ? null : openAt(tree, from);
    const lineStart = text.lastIndexOf('\n', from - 1) + 1;
    if (node === null || lineStart === lastLine) {
      continue;
    }
    const lineBreak = text.indexOf('\n', from);
    const lineEnd = lineBreak < 0 ? text.length : lineBreak;
    const nameTo = from + hit[0].length;
    const wordsFrom = nameTo + /^[ \t]*[:,]?[ \t]*/.exec(text.slice(nameTo, lineEnd))![0].length;
    const cell = cellOf(node);
    const end = endOf(text, { from, wordsFrom, lineEnd, cell });
    const words = text.slice(wordsFrom, end).trimEnd();
    if (words === '') {
      continue;
    }
    for (let at = text.indexOf('\n', counted); at >= 0 && at < from; at = text.indexOf('\n', at + 1)) {
      lineNumber++;
    }
    [counted, lastLine] = [lineStart, lineStart];
    const line = text.slice(lineStart, lineEnd);
    const to = wordsFrom + words.length;
    const whole = cell === null && LIST_MARK.test(text.slice(lineStart, from)) && text.slice(to, lineEnd).trim() === '';
    found.push({ from, nameTo, to, words, lineNumber, line, at: from - lineStart, whole, cell: cell !== null });
  }
  return found;
}
