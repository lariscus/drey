/**
 * Which stretches of a note Live Preview draws in one piece: the tables and the HTML regions. The editor draws by it
 * (`libs/markdown-surface/src/live-preview/block-render.ts`), and `shared/drawn-pictures/` asks by it what a note loads.
 */
import type { SyntaxNode } from '@lezer/common';

export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/**
 * The table's REAL extent inside its `Table` node: the delimiter row plus
 * every body row that actually carries a pipe. lezer-markdown keeps
 * absorbing: every following paragraph line becomes a `TableRow` (a
 * pipe-less line arrives as a single-cell row with no delimiter) and the
 * node ends at the PARAGRAPH -- so a paragraph glued to the table (no blank
 * line, e.g. a Backspace ate it) would be swallowed by the widget: its
 * lines render as table rows and the reveal/atomic ranges stretch over
 * them. This walk is the shared clamp for the widget range, the reveal
 * container and the table-Enter handler. `null` for a degenerate node
 * without a delimiter row.
 */
export function realTableExtent(table: SyntaxNode): SyntaxNode | null {
  let extent: SyntaxNode | null = table.getChild('TableDelimiter');
  for (const row of table.getChildren('TableRow')) {
    if (row.getChild('TableDelimiter') === null) {
      break;
    }
    extent = row;
  }
  return extent;
}

/**
 * The runs of rows with a pipe that the parser took into `table` after its real extent (`extentTo`): a second table
 * glued in after a plain line of text arrives as rows of the same node. Each run of two rows or more is a table of its
 * own; its first row is the header, its second the delimiter row.
 */
export function absorbedTableRuns(table: SyntaxNode, extentTo: number): readonly (readonly SyntaxNode[])[] {
  const runs: SyntaxNode[][] = [[]];
  for (const row of table.getChildren('TableRow')) {
    if (row.to <= extentTo) {
      continue;
    }
    if (row.getChild('TableDelimiter') === null) {
      runs.push([]);
    } else {
      runs.at(-1)!.push(row);
    }
  }
  return runs.filter((run) => run.length >= 2);
}

/**
 * The second table glued into `table` whose lines hold `pos` (`absorbedTableRuns`): its header row, its delimiter row
 * and its last row; `null` on a line without a pipe.
 */
export function absorbedTableRunAt(table: SyntaxNode, extentTo: number, pos: number): { from: SyntaxNode; delim: SyntaxNode; to: SyntaxNode } | null {
  const run = absorbedTableRuns(table, extentTo).find((rows) => rows[0]!.from <= pos && pos <= rows.at(-1)!.to);
  return run === undefined ? null : { from: run[0]!, delim: run[1]!, to: run.at(-1)! };
}

/** Elements that never take a closing tag. */
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

const TAG_SCAN = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*?)?(\/?)>/g;

function withoutComments(source: string): string {
  let [out, at] = ['', 0];
  for (let from = source.indexOf('<!--'); from >= 0; from = source.indexOf('<!--', at)) {
    const end = source.indexOf('-->', from + 4);
    if (end < 0) {
      break;
    }
    out += source.slice(at, from);
    at = end + 3;
  }
  return out + source.slice(at);
}

/**
 * Net count of opened-minus-closed HTML tags in `source` (void and
 * self-closing tags ignored, comments stripped). Positive means the
 * fragment leaves tags open: CommonMark ends an HTML block at the first
 * blank line, so one logical element (`<details>`) frequently spans
 * several `HTMLBlock` nodes.
 */
export function htmlTagBalance(source: string): number {
  const text = withoutComments(source);
  let balance = 0;
  // Behind the last `>` no tag ends; without it every `<` there would look for one to the end of the text.
  for (const [, closing, rawTag, selfClosing] of text.slice(0, text.lastIndexOf('>') + 1).matchAll(TAG_SCAN)) {
    if (!VOID_TAGS.has(rawTag!.toLowerCase()) && (!selfClosing || closing)) {
      balance += closing ? -1 : 1;
    }
  }
  return balance;
}

/** The HTML blocks as they are drawn: one that leaves tags open takes the following ones with it, and what stands between. */
export function htmlRegions(blocks: readonly Stretch[], slice: (from: number, to: number) => string): readonly Stretch[] {
  const regions: Stretch[] = [];
  const balanceOf = ({ from, to }: Stretch): number => htmlTagBalance(slice(from, to));
  for (let i = 0; i < blocks.length; i++) {
    const { from } = blocks[i]!;
    let balance = balanceOf(blocks[i]!);
    while (balance > 0 && i + 1 < blocks.length) {
      i++;
      balance += balanceOf(blocks[i]!);
    }
    regions.push({ from, to: blocks[i]!.to });
  }
  return regions;
}
