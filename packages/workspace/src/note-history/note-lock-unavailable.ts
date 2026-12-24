/**
 * The save lock could not be taken (ADR-0060): another process
 * held it past the wait, or the lock folder cannot be written. Nothing was
 * written; the caller still has its text and says so — never a silent write
 * without the lock.
 */
export class NoteLockUnavailableError extends Error {
  readonly code = 'note_lock_unavailable';

  constructor(
    readonly reason: 'held' | 'folder',
    cause?: unknown,
  ) {
    super(reason === 'held' ? 'the note is being written by another process' : 'the save lock folder cannot be used', cause === undefined ? undefined : { cause });
    this.name = 'NoteLockUnavailableError';
  }
}

export function isNoteLockUnavailable(error: unknown): error is NoteLockUnavailableError {
  return error instanceof NoteLockUnavailableError || (error as { code?: unknown } | null)?.code === 'note_lock_unavailable';
}
