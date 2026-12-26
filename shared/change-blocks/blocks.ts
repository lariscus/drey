import type { SyntaxNode } from '@lezer/common';
import { GFM, type MarkdownParser, parser } from '@lezer/markdown';
import { frontmatterEnd } from '../frontmatter-end';
import { parseCalloutMarker } from '../markdown/callouts';
import { linkGrammar } from '../markdown/link-grammar';
import type { BlockKind, TextSpan } from './types';

/** One block of a note: whole lines, without the line break at its end. Every line that is not blank is in one. */
export interface Block extends TextSpan {
  readonly kind: BlockKind;
  readonly text: string;
  /** What makes two blocks the same: the text without spaces nobody sees and without a list item's number. */
  readonly key: string;
  /** An item of a numbered list: its number, and which list it is in. */
  readonly number: { readonly from: number; readonly text: string; readonly list: number } | null;
  /** Code that is never closed: it takes in all that follows. */
  readonly open: boolean;
}

let grammar: MarkdownParser | null = null;

/** The blocks as the editor's own grammar sees them. */
function blockParser(): MarkdownParser {
  grammar ??= parser.configure([GFM, ...linkGrammar]);
  return grammar;
}

const KINDS: Readonly<Record<string, BlockKind>> = {
  Paragraph: 'paragraph',
  Task: 'paragraph',
  Blockquote: 'quote',
  FencedCode: 'code',
  CodeBlock: 'code',
  MathBlock: 'math',
  HTMLBlock: 'html',
  CommentBlock: 'html',
  ProcessingInstructionBlock: 'html',
};

interface Found {
  kind: BlockKind;
  first: number;
  last: number;
  list: number | null;
  open?: boolean;
}

/** Reads a text's lines: which line an offset is on, and where a line starts. */
class Lines {
  readonly starts: readonly number[];

  constructor(readonly text: string) {
    const starts = [0];
    for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) {
      starts.push(at + 1);
    }
    this.starts = starts;
  }

  at(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid]! <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }

  end(line: number): number {
    return line + 1 < this.starts.length ? this.starts[line + 1]! - 1 : this.text.length;
  }

  blank(line: number): boolean {
    return this.text.slice(this.starts[line], this.end(line)).trim() === '';
  }
}

/** The blocks of a tree by lines; an item of a list is one without the items nested in it. */
class Walk {
  readonly found: Found[] = [];

  constructor(
    private readonly lines: Lines,
    private readonly offset: number,
  ) {}

  /** `node`'s children as blocks. */
  into(node: SyntaxNode): void {
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      this.block(child);
    }
  }

  private block(node: SyntaxNode): void {
    if (node.name === 'BulletList' || node.name === 'OrderedList') {
      for (let item = node.firstChild; item !== null; item = item.nextSibling) {
        const line = this.lines.at(item.from + this.offset);
        this.add('item', line, line, node.name === 'OrderedList' ? node.from : null);
        this.into(item);
      }
    } else if (node.name === 'Table') {
      this.table(node);
    } else if (node.name !== 'ListMark') {
      const kind = /Heading/.test(node.name) ? 'heading' : (KINDS[node.name] ?? 'other');
      this.add(kind, this.lines.at(node.from + this.offset), this.lines.at(Math.max(node.from, node.to - 1) + this.offset), null);
      if (node.name === 'FencedCode' && node.getChildren('CodeMark').length < 2) {
        this.found.at(-1)!.open = true;
      }
    }
  }

  /**
   * The grammar takes every line under a table into it until a blank one. The editor ends a table at the first line
   * without a pipe (`realTableExtent`), so what follows is text here too.
   */
  private table(node: SyntaxNode): void {
    const first = this.lines.at(node.from + this.offset);
    const last = this.lines.at(Math.max(node.from, node.to - 1) + this.offset);
    const glued = node.getChildren('TableRow').find((row) => row.getChild('TableDelimiter') === null);
    const end = glued === undefined ? last : this.lines.at(glued.from + this.offset) - 1;
    this.add('table', first, end, null);
    if (end < last) {
      this.add('paragraph', end + 1, last, null);
    }
  }

  /** What starts on a line another block has belongs to that block: the first line of an item is the item. */
  private add(kind: BlockKind, first: number, last: number, list: number | null): void {
    const before = this.found.at(-1);
    let end = last;
    while (end > first && this.lines.blank(end)) {
      end--;
    }
    if (before !== undefined && first <= before.last) {
      before.last = Math.max(before.last, end);
    } else {
      this.found.push({ kind, first, last: end, list });
    }
  }
}

const NUMBER = /^([ \t]*)(\d{1,9})(?=[.)])/;

function keyOf(kind: BlockKind, text: string): string {
  if (kind === 'code' || kind === 'frontmatter' || kind === 'math' || kind === 'html') {
    return text;
  }
  // The indentation and the line breaks say something; other runs of spaces do not.
  return text.replace(/[ \t]+$/gm, '').replace(/(?<=\S)[ \t]+/g, ' ');
}

/** The blocks of a note in order. */
export function blocksOf(text: string): Block[] {
  const lines = new Lines(text);
  const body = frontmatterEnd(text);
  const walk = new Walk(lines, body);
  if (body > 0) {
    walk.found.push({ kind: 'frontmatter', first: 0, last: lines.at(text[body - 1] === '\n' ? body - 1 : body), list: null });
  }
  walk.into(blockParser().parse(text.slice(body)).topNode);
  return withLooseLines(walk.found, lines).map(({ kind, first, last, list, open }) => {
    const from = lines.starts[first]!;
    const to = lines.end(last);
    const own = text.slice(from, to);
    const number = list === null ? null : NUMBER.exec(own);
    const callout = kind === 'quote' && parseCalloutMarker(own.replace(/^[ \t]*>[ \t]?/, '')) !== null;
    return {
      kind: callout ? 'callout' : kind,
      from,
      to,
      text: own,
      key: keyOf(kind, number === null ? own : `${number[1]}1${own.slice(number[0].length)}`),
      number: number === null ? null : { from: from + number[1]!.length, text: number[2]!, list: list! },
      open: open === true,
    };
  });
}

/** The lines the grammar puts into no block, each run as one of its own: nothing of the text is passed over. */
function withLooseLines(found: readonly Found[], lines: Lines): Found[] {
  const out: Found[] = [];
  let next = 0;
  const loose = (until: number): void => {
    for (; next < until; next++) {
      if (!lines.blank(next)) {
        const last = out.at(-1);
        if (last !== undefined && last.kind === 'other' && last.last === next - 1) {
          last.last = next;
        } else {
          out.push({ kind: 'other', first: next, last: next, list: null });
        }
      }
    }
  };
  for (const block of found) {
    loose(block.first);
    out.push(block);
    next = block.last + 1;
  }
  loose(lines.starts.length);
  return out;
}
