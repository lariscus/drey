/**
 * Errands in a note (ADR-0176): `!name` and words for the Assistant, found by a fixed rule and never by a model. What is
 * found here is text of the note: it starts nothing until the owner presses it. The window draws by this rule, and the
 * main process judges a start and a write by it, so what he pressed and what is done are the same. Pure of the grammar:
 * main brings it by `in-text.ts`, the window by the host's `api.editor.markdownTree`.
 */
import type { SyntaxNode, Tree } from '@lezer/common';
import { frontmatterEnd } from '../frontmatter-end';
import { endOf } from './ending';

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

/** The words that always work, whatever name was chosen. */
const SHIPPED = ['pia', 'assistant'];

/** The names an errand can call, longest first: the shipped words, the name in force and the one the owner chose. */
export function errandNames(inForce: string, chosen: string): readonly string[] {
  const names = [...SHIPPED, inForce, chosen]
    .map((name) => name.replace(/\s+/g, ''))
    // A letter that is another one in small stays as it is, or the name in the text would not be found.
    .map((name) => (new RegExp(`^${literal(name.toLowerCase())}$`, 'iu').test(name) ? name.toLowerCase() : name))
    .filter((name) => name !== '');
  return [...new Set(names)].sort((a, b) => b.length - a.length);
}

/** Where a `!name` is no errand: code, quotes, HTML and the parts of a link nobody reads. */
const CLOSED: ReadonlySet<string> = new Set([
  'Blockquote', 'FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'Comment', 'CommentBlock',
  'ProcessingInstruction', 'ProcessingInstructionBlock', 'URL', 'LinkTitle', 'LinkLabel', 'LinkReference', 'Autolink', 'MathBlock',
]);

const LIST_MARK = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?$/;

/** A name inside a pattern with the `u` flag, which refuses a backslash before anything but these signs. */
const literal = (name: string): string => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

function callsOf(names: readonly string[]): RegExp {
  const all = names.map(literal).join('|');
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

/** The note's text as the grammar reads it. The frontmatter is no Markdown: read as such, its last line would be a heading. */
export function bodyTree(text: string, treeOf: (text: string) => Tree): Tree {
  const body = frontmatterEnd(text);
  return treeOf(text.slice(0, body).replace(/[^\n]/g, ' ') + text.slice(body));
}

/** The errands of a note in their order, at most one in a line: the next one shows once the first is done. */
export function errandsIn(text: string, names: readonly string[], treeOf: (text: string) => Tree): readonly FoundErrand[] {
  const calls = callsOf(names);
  const hits = text.includes('!') ? [...text.matchAll(calls)] : [];
  if (hits.length === 0) {
    return [];
  }
  const body = frontmatterEnd(text);
  const tree = bodyTree(text, treeOf);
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
    const end = endOf(text, { tree, node, from, wordsFrom, lineStart, lineEnd, cell });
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
