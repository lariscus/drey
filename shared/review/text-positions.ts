/**
 * Offsets and MRSF positions over one note text (LF line ends): MRSF lines
 * are 1-based, columns 0-based UTF-16 code units — exactly a JavaScript
 * string index within the line (MRSF §2).
 */

/** The 1-based line fields of a span, as MRSF writes them. */
export interface MrsfSpan {
  readonly line: number;
  readonly end_line: number;
  readonly start_column: number;
  readonly end_column: number;
}

/** The offset each line starts at; index 0 is line 1. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1);
  }
  return starts;
}

/** The 1-based line holding `offset`. */
export function lineAt(starts: readonly number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo + 1;
}

/** The MRSF span of the text range `[from, to)`. */
export function spanOf(text: string, from: number, to: number): MrsfSpan {
  const starts = lineStarts(text);
  const line = lineAt(starts, from);
  const endLine = lineAt(starts, to);
  return {
    line,
    end_line: endLine,
    start_column: from - starts[line - 1],
    end_column: to - starts[endLine - 1],
  };
}

/** The end offset of a 1-based line (before its `\n`). */
function lineEnd(text: string, starts: readonly number[], line: number): number {
  return line < starts.length ? starts[line] - 1 : text.length;
}

/**
 * The text range MRSF line fields point at, or `null` when the lines are
 * gone. Without columns the whole lines; columns past a line's end are
 * clamped to it.
 */
export function rangeOf(
  text: string,
  fields: { line?: number; end_line?: number; start_column?: number; end_column?: number },
  starts: readonly number[] = fields.line === undefined ? [] : lineStarts(text),
): { from: number; to: number } | null {
  if (fields.line === undefined) {
    return null;
  }
  const endLine = fields.end_line ?? fields.line;
  if (fields.line < 1 || endLine < fields.line || endLine > starts.length) {
    return null;
  }
  const firstEnd = lineEnd(text, starts, fields.line);
  const lastEnd = lineEnd(text, starts, endLine);
  const from = Math.min(starts[fields.line - 1] + (fields.start_column ?? 0), firstEnd);
  const to =
    fields.end_column === undefined ? lastEnd : Math.min(starts[endLine - 1] + fields.end_column, lastEnd);
  return to < from ? { from, to: from } : { from, to };
}
