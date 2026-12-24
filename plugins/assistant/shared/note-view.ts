/**
 * The sections a run of changes to a note touched (the thread's *written* rows): a unified diff
 * whose hunks name their sections, and the heading names a person reads. Pure string in, pure
 * string out.
 */
import { splitSections } from '../../../shared/heading-sections';

function normalize(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n/g, '\n') : text;
}

const CONTEXT = 2;
/** Above this many cells the middle of the diff is not aligned line by line (a whole rewrite). */
const MAX_CELLS = 4_000_000;
const PRE_HEADING = '(before the first heading)';

interface DiffRow {
  type: 'context' | 'add' | 'del';
  text: string;
  beforeLine: number | null;
  afterLine: number | null;
}

/** The longest-common-subsequence walk over two line arrays (rows numbered from 1). */
function alignLines(a: readonly string[], b: readonly string[]): DiffRow[] {
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      rows.push({ type: 'context', text: a[i], beforeLine: i + 1, afterLine: j + 1 });
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) {
      rows.push({ type: 'del', text: a[i], beforeLine: i + 1, afterLine: null });
      i++;
    } else {
      rows.push({ type: 'add', text: b[j], beforeLine: null, afterLine: j + 1 });
      j++;
    }
  }
  return rows;
}

function splitLines(text: string): string[] {
  const lines = normalize(text).split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/** Every row of the diff, the unchanged head and tail included. */
function diffRows(before: string, after: string): DiffRow[] {
  const a = splitLines(before);
  const b = splitLines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) {
    head++;
  }
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++;
  }
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const rows: DiffRow[] = a.slice(0, head).map((text, i) => ({ type: 'context', text, beforeLine: i + 1, afterLine: i + 1 }));
  const middle =
    midA.length * midB.length > MAX_CELLS
      ? [
          ...midA.map((text, i): DiffRow => ({ type: 'del', text, beforeLine: i + 1, afterLine: null })),
          ...midB.map((text, i): DiffRow => ({ type: 'add', text, beforeLine: null, afterLine: i + 1 })),
        ]
      : alignLines(midA, midB);
  for (const row of middle) {
    rows.push({
      ...row,
      beforeLine: row.beforeLine === null ? null : row.beforeLine + head,
      afterLine: row.afterLine === null ? null : row.afterLine + head,
    });
  }
  const aEnd = a.length - tail;
  a.slice(aEnd).forEach((text, i) => rows.push({ type: 'context', text, beforeLine: aEnd + i + 1, afterLine: b.length - tail + i + 1 }));
  return rows;
}

/** The characters of `after` that differ from `before`: what is left when the shared head and tail are cut. */
function changedColumns(before: string, after: string): { from: number; to: number } {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) {
    head++;
  }
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail++;
  }
  return { from: head, to: Math.max(head, after.length - tail) };
}

/** The heading a line sits under (`## Name`), or the pre-heading label. */
function sectionAt(text: string, line: number): string {
  let found = PRE_HEADING;
  for (const section of splitSections(normalize(text))) {
    if (section.line > line) {
      break;
    }
    if (section.level > 0) {
      found = `${'#'.repeat(section.level)} ${section.heading}`;
    }
  }
  return found;
}

/** A run of lines of the NEW text the diff touches (1-based, inclusive); a deletion marks the line that now follows it. */
export interface DiffMark {
  fromLine: number;
  toLine: number;
  /**
   * A single line that was changed in place (one line out, one line in): the characters of the new
   * line that differ, 0-based, `to` exclusive — the editor then marks just those (board 7t).
   */
  cols?: { from: number; to: number };
}

export interface NoteDiff {
  /** The unified diff, hunk headers carrying the section names. */
  text: string;
  /** The sections the hunks touch, in order, each once. */
  sections: string[];
  /** The hunks the diff has: what the composer chip counts as "edits" (req-310). */
  hunks: number;
  /** Where the changes sit in the new text: what the editor marks (board 7t). Same hunks as `text`. */
  marks: DiffMark[];
}

/**
 * `before` → `after` as a unified diff with two lines of context; `null` when
 * the two are the same text (line endings aside).
 */
export function noteDiff(before: string, after: string): NoteDiff | null {
  if (normalize(before) === normalize(after)) {
    return null;
  }
  const rows = diffRows(before, after);
  const changed = rows.flatMap((row, i) => (row.type === 'context' ? [] : [i]));
  if (changed.length === 0) {
    return null;
  }
  // Group the changes into hunks: a gap of unchanged rows up to twice the context joins two changes.
  const groups: { from: number; to: number }[] = [];
  for (const at of changed) {
    const last = groups[groups.length - 1];
    if (last !== undefined && at - last.to <= CONTEXT * 2 + 1) {
      last.to = at;
    } else {
      groups.push({ from: at, to: at });
    }
  }
  const sections: string[] = [];
  const marks: DiffMark[] = [];
  const out: string[] = ['--- note, as you last saw it', '+++ note, now'];
  for (const group of groups) {
    const changedRows = rows.slice(group.from, group.to + 1).filter((row) => row.type !== 'context');
    const addedLines = changedRows.flatMap((row) => (row.afterLine !== null ? [row.afterLine] : []));
    if (addedLines.length > 0) {
      const mark: DiffMark = { fromLine: Math.min(...addedLines), toLine: Math.max(...addedLines) };
      const removed = changedRows.filter((row) => row.type === 'del');
      const added = changedRows.filter((row) => row.type === 'add');
      if (removed.length === 1 && added.length === 1) {
        mark.cols = changedColumns(removed[0].text, added[0].text);
      }
      marks.push(mark);
    } else {
      // Only deletions: the line that now follows the gap carries the mark.
      const next = rows.slice(group.to + 1).find((row) => row.afterLine !== null);
      const line = next?.afterLine ?? splitLines(after).length;
      marks.push({ fromLine: line, toLine: line });
    }
    const start = Math.max(0, group.from - CONTEXT);
    const end = Math.min(rows.length - 1, group.to + CONTEXT);
    const slice = rows.slice(start, end + 1);
    const beforeRows = slice.filter((row) => row.beforeLine !== null);
    const afterRows = slice.filter((row) => row.afterLine !== null);
    const beforeStart = beforeRows[0]?.beforeLine ?? 0;
    const afterStart = afterRows[0]?.afterLine ?? 0;
    const firstChange = rows[group.from];
    const section =
      firstChange.afterLine !== null
        ? sectionAt(after, firstChange.afterLine)
        : sectionAt(before, firstChange.beforeLine ?? 1);
    if (!sections.includes(section)) {
      sections.push(section);
    }
    out.push(`@@ -${beforeStart},${beforeRows.length} +${afterStart},${afterRows.length} @@ ${section}`);
    for (const row of slice) {
      out.push(`${row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}${row.text}`);
    }
  }
  return { text: out.join('\n'), sections, hunks: groups.length, marks };
}

/**
 * The heading texts a diff's sections name, for a row a person reads (*Clients subscribe through
 * the engine*): the `#` marks are dropped; text before the first heading comes back as `''` (the
 * renderer then names the note itself).
 */
export function plainSectionNames(sections: readonly string[]): string[] {
  return sections.map((section) => (section === PRE_HEADING ? '' : section.replace(/^#+\s+/, '')));
}

/** The sections a run of changes (each `before` → `after`) touched, in order, each once. */
export function sectionsChanged(changes: readonly { before: string; after: string }[]): string[] {
  const names: string[] = [];
  for (const change of changes) {
    for (const name of plainSectionNames(noteDiff(change.before, change.after)?.sections ?? [])) {
      if (!names.includes(name)) {
        names.push(name);
      }
    }
  }
  return names;
}
