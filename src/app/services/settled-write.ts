import type { NoteSaveConflict } from '../../../shared/ipc-api';

/** One write as it is sent: the text and the state of the file it is meant for. */
export interface WriteAttempt {
  readonly body: string;
  /** The file's time the text is meant for; absent: not known, no check. */
  readonly baseModifiedMs?: number;
  readonly origin?: string;
  readonly force?: boolean;
}

interface WriteAnswer {
  readonly conflict?: NoteSaveConflict;
}

/** What to do with a version that is in the way: the text to write, or null to write nothing. */
export type SettleConflict = (versions: { base: string; disk: string; mine: string }) => Promise<string | null>;

export type SettledWrite<R> =
  | { readonly kind: 'written'; readonly result: R; readonly body: string }
  /** The version on disk was chosen as it is: nothing was written, `body` is the text given up for it. */
  | { readonly kind: 'disk'; readonly body: string }
  | { readonly kind: 'stopped' };

/**
 * Writes a text guarded (ADR-0060): a file that changed is settled, and the answer is written against the very
 * version it was given for, so a further change asks again. `base` is the file's text as the writer last saw it: a
 * version that says the same only has another time and is no question.
 */
export async function writeSettled<R extends WriteAnswer>(
  first: WriteAttempt,
  base: string,
  write: (attempt: WriteAttempt) => Promise<R>,
  settle: SettleConflict,
): Promise<SettledWrite<R>> {
  let attempt = first;
  let seen = base;
  let shown: NoteSaveConflict | null = null;
  for (;;) {
    const result = await write(attempt);
    const disk = result.conflict;
    if (disk === undefined) {
      return { kind: 'written', result, body: attempt.body };
    }
    if (attempt.force === true) {
      return { kind: 'stopped' };
    }
    if (shown !== null && shown.content === disk.content && shown.modifiedMs === disk.modifiedMs) {
      // A document route compares no time: this is the version the answer was given for.
      attempt = { ...attempt, force: true };
      continue;
    }
    let { body, origin } = attempt;
    if (disk.content !== seen) {
      const settled = await settle({ base: seen, disk: disk.content, mine: body });
      if (settled === null) {
        return { kind: 'stopped' };
      }
      if (settled === disk.content) {
        return { kind: 'disk', body };
      }
      body = settled;
      origin = 'conflict';
    }
    shown = disk;
    seen = disk.content;
    attempt = { body, baseModifiedMs: disk.modifiedMs, ...(origin === undefined ? {} : { origin }) };
  }
}
