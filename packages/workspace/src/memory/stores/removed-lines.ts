/**
 * The lines that left Pia's memory, kept beside it so that nothing goes without a way back:
 *
 *     - 2026-12-24 deleted · 2026-11-09 · you · never touch the generated client [pinned]
 *
 * `deleted` and `edited` are the owner's own doing, `dropped` is a line he let go on the memory card, `full` one the
 * memory's length pushed out. The part after the first ` · ` is the line as it stood. Oldest first; the newest
 * {@link REMOVED_LINES_MAX} stay. A row in no such form stays where it stands. Pure.
 */
export type RemovedReason = 'deleted' | 'edited' | 'dropped' | 'full';

export interface RemovedLine {
  readonly date: string;
  readonly reason: RemovedReason;
  /** The memory line without its bullet, its pin marker included. */
  readonly line: string;
}

/** A row of the file: a line that left, or text this version does not read. */
export type RemovedRow = RemovedLine | string;

export const REMOVED_LINES_MAX = 200;

const HEADER = '# Lines that left the memory';
const ROW = /^- (\d{4}-\d{2}-\d{2}) (deleted|edited|dropped|full) · (.+)$/;

export function parseRemovedLines(text: string | null): readonly RemovedRow[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((row) => row.trimEnd())
    .filter((row) => row !== '' && row !== HEADER)
    .map((row): RemovedRow => {
      const match = ROW.exec(row);
      return match === null ? row : { date: match[1]!, reason: match[2] as RemovedReason, line: match[3]! };
    });
}

export function serializeRemovedLines(rows: readonly RemovedRow[]): string {
  let over = rows.filter((row) => typeof row !== 'string').length - REMOVED_LINES_MAX;
  const kept = rows.filter((row) => typeof row === 'string' || over-- <= 0);
  return `${[HEADER, '', ...kept.map((row) => (typeof row === 'string' ? row : `- ${row.date} ${row.reason} · ${row.line}`))].join('\n')}\n`;
}
