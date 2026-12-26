import type { TextSpan } from './types';

/** One cell of a table line: from its opening pipe (if it has one) to the next pipe. */
export interface Cell extends TextSpan {
  /** Behind the opening pipe. */
  readonly inner: number;
  /** The cell's Markdown without the padding, and where it starts. */
  readonly text: string;
  readonly textFrom: number;
}

/** One line of a table. Cells beyond the header's width, which a table does not show, belong to its end. */
export interface TableLine extends TextSpan {
  readonly text: string;
  readonly cells: readonly Cell[];
  /** Where the closing pipe stands (the line's end when it has none). */
  readonly closing: number;
}

/** A table by its lines: 0 the header, 1 the row of dashes, 2 and on the body. */
export interface Table extends TextSpan {
  readonly lines: readonly TableLine[];
  readonly width: number;
}

/** Offsets of the pipes that part cells: one behind a backslash is text, inside `code` too, as GFM reads it. */
function pipesOf(line: string): number[] {
  const pipes: number[] = [];
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '|' && !escaped) {
      pipes.push(i);
    }
    escaped = !escaped && line[i] === '\\';
  }
  return pipes;
}

function lineOf(text: string, from: number, width: number): TableLine {
  const end = text.trimEnd().length;
  const start = text.length - text.trimStart().length;
  const pipes = pipesOf(text);
  const opens = pipes[0] === start;
  const closes = pipes.length > (opens ? 1 : 0) && pipes.at(-1) === end - 1;
  const starts = opens ? pipes : [start, ...pipes];
  const count = closes ? starts.length - 1 : starts.length;
  const cells = starts.slice(0, count).map((at, i): Cell => {
    const inner = at + (i > 0 || opens ? 1 : 0);
    const to = i + 1 < starts.length ? starts[i + 1]! : text.length;
    const raw = text.slice(inner, to);
    const own = raw.trim();
    return { from: from + at, inner: from + inner, to: from + to, text: own, textFrom: from + inner + (own === '' ? 0 : raw.indexOf(own)) };
  });
  const kept = cells.slice(0, width);
  const closing = kept.length < cells.length ? cells[width]!.from : closes ? from + starts.at(-1)! : from + text.length;
  return { from, to: from + text.length, text, cells: kept, closing };
}

/** The table a block of the text is, line by line. */
export function tableOf(text: string, span: TextSpan): Table {
  let at = span.from;
  let width = Number.POSITIVE_INFINITY;
  const lines = text
    .slice(span.from, span.to)
    .split('\n')
    .map((own) => {
      const line = lineOf(own, at, width);
      at += own.length + 1;
      width = width === Number.POSITIVE_INFINITY ? line.cells.length : width;
      return line;
    });
  return { from: span.from, to: span.to, lines, width: lines[0]!.cells.length };
}

export function cellText(line: TableLine, column: number): string {
  return line.cells[column]?.text ?? '';
}

/** A column's alignment as its cell in the row of dashes says it. */
export function alignmentOf(table: Table, column: number): string {
  const cell = cellText(table.lines[1]!, column);
  return `${cell.startsWith(':') ? 'left' : ''}${cell.endsWith(':') ? 'right' : ''}`;
}
