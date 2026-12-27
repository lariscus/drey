import type { IBuffer, IBufferLine } from '@xterm/xterm';
import type { Span } from '../../../shared/terminal/find-text';

/** A line as the program wrote it, over all the rows it wraps to. */
export interface LogicalLine {
  readonly row: number;
  readonly text: string;
  /** Where the text of each row begins. */
  readonly starts: readonly number[];
}

export interface Hit {
  readonly row: number;
  readonly col: number;
  /** In cells, over the end of a row into the next. */
  readonly size: number;
}

const ROWS_A_STEP = 256;

/**
 * The lines of a buffer from the newest up; each row is read once. Null where the caller may let others work. Rows
 * count as they stood at the start: `moved` says by how many the buffer has shifted since (output drops old rows).
 */
export function* linesUp(buffer: IBuffer, moved: () => number): Generator<LogicalLine | null, void> {
  let read = 0;
  for (let row = buffer.length - 1; row >= 0; row -= 1) {
    const parts: string[] = [];
    let below: IBufferLine | undefined;
    for (; ; row -= 1) {
      const line = buffer.getLine(row + moved());
      if (line === undefined) {
        return;
      }
      parts.push(rowText(line, below));
      if (++read % ROWS_A_STEP === 0) {
        yield null;
      }
      if (!line.isWrapped || row === 0) {
        break;
      }
      below = line;
    }
    parts.reverse();
    let at = 0;
    const starts = parts.map((part) => (at += part.length) - part.length);
    if (at > 0) {
      yield { row, text: parts.join(''), starts };
    }
  }
}

/** The line as the program wrote it that `row` belongs to; null outside the buffer. */
export function lineAt(buffer: IBuffer, row: number): LogicalLine | null {
  if (buffer.getLine(row) === undefined) {
    return null;
  }
  let first = row;
  while (first > 0 && buffer.getLine(first)!.isWrapped) {
    first -= 1;
  }
  const lines = [buffer.getLine(first)!];
  for (let next = buffer.getLine(first + lines.length); next?.isWrapped === true; next = buffer.getLine(first + lines.length)) {
    lines.push(next);
  }
  const parts = lines.map((line, at) => rowText(line, lines[at + 1]));
  let at = 0;
  const starts = parts.map((part) => (at += part.length) - part.length);
  return { row: first, text: parts.join(''), starts };
}

function rowText(line: IBufferLine, below: IBufferLine | undefined): string {
  const text = line.translateToString(below === undefined);
  // A wide character that did not fit leaves an empty cell at the end of the row; the program wrote no space there.
  const gap = below?.getCell(0)?.getWidth() === 2 && line.getCell(line.length - 1)?.getChars() === '';
  return gap ? text.slice(0, -1) : text;
}

/** Where a hit stands in the buffer; null when its rows are gone. */
export function hitOf(buffer: IBuffer, cols: number, line: LogicalLine, [start, length]: Span, moved: number): Hit | null {
  const from = cellOf(buffer, line, start, moved);
  const last = cellOf(buffer, line, start + length - 1, moved);
  if (from === null || last === null) {
    return null;
  }
  return { row: from.row, col: from.col, size: (last.row - from.row) * cols + last.col + last.width - from.col };
}

function cellOf(buffer: IBuffer, line: LogicalLine, offset: number, moved: number): { row: number; col: number; width: number } | null {
  const after = line.starts.findIndex((start) => start > offset);
  const part = (after === -1 ? line.starts.length : after) - 1;
  const row = buffer.getLine(line.row + part + moved);
  let at = line.starts[part]!;
  for (let col = 0; row !== undefined && col < row.length; col += 1) {
    const cell = row.getCell(col)!;
    const width = cell.getWidth();
    at += width === 0 ? 0 : cell.getChars().length || 1;
    if (width > 0 && offset < at) {
      return { row: line.row + part, col, width };
    }
  }
  return null;
}
