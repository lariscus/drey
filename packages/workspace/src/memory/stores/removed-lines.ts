/**
 * The lines that left Pia's memory, kept beside it so that nothing goes without a way back:
 *
 *     - 2026-12-24 deleted · 2026-11-09 · you · never touch the generated client [pinned]
 *
 * `deleted` and `edited` are the owner's own doing, `dropped` is a line he let go on the memory card, `full` one the
 * memory's length pushed out. The part after the first ` · ` is the line as it stood. Oldest first; the newest
 * {@link REMOVED_LINES_MAX} stay. Pure.
 */
export type RemovedReason = 'deleted' | 'edited' | 'dropped' | 'full';

export interface RemovedLine {
  readonly date: string;
  readonly reason: RemovedReason;
  /** The memory line without its bullet, its pin marker included. */
  readonly line: string;
}

export const REMOVED_LINES_MAX = 200;

const HEADER = '# Lines that left the memory';
const ROW = /^- (\d{4}-\d{2}-\d{2}) (deleted|edited|dropped|full) · (.+)$/;

export function parseRemovedLines(text: string | null): readonly RemovedLine[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((row) => ROW.exec(row.trimEnd()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ date: match[1]!, reason: match[2] as RemovedReason, line: match[3]! }));
}

export function serializeRemovedLines(lines: readonly RemovedLine[]): string {
  const rows = lines.slice(-REMOVED_LINES_MAX).map(({ date, reason, line }) => `- ${date} ${reason} · ${line}`);
  return `${[HEADER, '', ...rows].join('\n')}\n`;
}
