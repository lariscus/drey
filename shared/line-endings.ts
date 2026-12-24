import { lineDiff } from './text-diff';

/**
 * A file's line ending, read once and written back (req-50). Vault and
 * tickets files are LF or CRLF; Drey parses an LF view of either and a
 * write-back restores what the file had, so an edit never flips a file's
 * endings. Pure string in, pure string out.
 */
export type LineEnding = '\n' | '\r\n';

/** The ending of the file's first line; LF for a file with one line or none. */
export function lineEndingOf(text: string): LineEnding {
  const at = text.indexOf('\n');
  return at > 0 && text[at - 1] === '\r' ? '\r\n' : '\n';
}

/** The text with every line break as LF. */
export function toLf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/** LF text written with `eol`: unchanged for LF, every `\n` as `\r\n` for CRLF. */
export function withLineEnding(text: string, eol: LineEnding): string {
  return eol === '\n' ? text : toLf(text).replace(/\n/g, '\r\n');
}

/**
 * Runs an LF-only text edit on a file of either ending and writes the result
 * with the file's ending. An edit that changes nothing returns `text` as it
 * was, byte for byte (a mixed-ending file is not normalised by a no-op).
 */
export function keepLineEnding(text: string, edit: (lf: string) => string): string {
  const lf = toLf(text);
  const out = edit(lf);
  return out === lf ? text : withLineEnding(out, lineEndingOf(text));
}

/**
 * {@link keepLineEnding} for a file that may mix both endings: every line the
 * edit left alone keeps its own ending, wherever lines were added or removed
 * around it. A changed line keeps the ending of the line it replaces; an
 * added line takes the ending of the last line replaced (or of the line
 * before it).
 */
export function keepEachLineEnding(text: string, edit: (lf: string) => string): string {
  const lf = toLf(text);
  const out = edit(lf);
  if (out === lf) {
    return text;
  }
  const endings = endingsOf(text);
  if (new Set(endings).size < 2) {
    return withLineEnding(out, lineEndingOf(text));
  }
  const after = out.split('\n');
  const source = sourceLines(lf.split('\n'), after);
  const last = endings.at(-1);
  return after.map((line, i) => (i === after.length - 1 ? line : line + (endings[source[i]] ?? last))).join('');
}

/** For each line of `after`, the index of the line of `before` whose ending it takes. */
function sourceLines(before: readonly string[], after: readonly string[]): number[] {
  // The equal lines at both ends need no diff, whose cost grows with the product of the lengths.
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) {
    head++;
  }
  let tail = 0;
  while (tail < shorter - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {
    tail++;
  }
  // The diff drops a last empty line; the same closing line on both sides keeps it.
  const middle = (lines: readonly string[]): string => [...lines.slice(head, lines.length - tail), 'end'].join('\n');
  const source = after.map((_, i) => (i < head ? i : i + before.length - after.length));
  let kept = Math.max(head - 1, 0);
  let removed: number[] = [];
  let added: number[] = [];
  for (const row of lineDiff(middle(before), middle(after))) {
    if (row.beforeLine !== null && row.afterLine === null) {
      removed.push(head + row.beforeLine - 1);
    } else if (row.beforeLine === null && row.afterLine !== null) {
      added.push(head + row.afterLine - 1);
    } else if (row.beforeLine !== null && row.afterLine !== null) {
      added.forEach((line, i) => (source[line] = removed[i] ?? removed.at(-1) ?? kept));
      removed = [];
      added = [];
      kept = head + row.beforeLine - 1;
      source[head + row.afterLine - 1] = kept;
    }
  }
  return source;
}

/** The ending of each line of `text` that has one. */
function endingsOf(text: string): LineEnding[] {
  return (text.match(/\r?\n/g) ?? []).map((ending) => (ending === '\n' ? '\n' : '\r\n'));
}
