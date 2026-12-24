import { closeSync, openSync, renameSync, rmSync, statSync } from 'node:fs';

/** Taking a file away lasts a moment: a guard this old was left by a process that died while it did. */
const GUARD_STALE_MS = 10_000;

/**
 * Takes a lock file away that was judged stale, and only that one: judging takes time, and another process may have
 * taken the stale one away and put its own there meanwhile. Whoever removes one holds a guard file beside it, looks
 * again (`stillJudged`) and removes it before anybody else can. Only a holder that stands still for more than
 * {@link GUARD_STALE_MS} between its look and the removal can still take a fresh lock away: its guard is dropped then.
 * False = nothing was removed; the next look at the file decides.
 */
export function takeStaleAway(file: string, stillJudged: () => boolean): boolean {
  const guard = `${file}.taking`;
  let held: number;
  try {
    held = openSync(guard, 'wx');
  } catch {
    dropDeadGuard(guard);
    return false;
  }
  try {
    if (!stillJudged()) {
      return false;
    }
    rmSync(file, { force: true });
    return true;
  } catch {
    return false; // another program holds the file for a moment
  } finally {
    letGo(held, guard);
  }
}

/** A guard another program holds for a moment stays, and is dropped once it is old; what was removed is removed. */
function letGo(held: number, guard: string): void {
  try {
    closeSync(held);
    rmSync(guard, { force: true });
  } catch {
    // Left to dropDeadGuard.
  }
}

function dropDeadGuard(guard: string): void {
  const own = `${guard}.${process.pid}`;
  try {
    // A date ahead of the clock is no fresh one either: the clock was set back since.
    if (Math.abs(Date.now() - statSync(guard).mtimeMs) > GUARD_STALE_MS) {
      renameSync(guard, own); // of two that see it, one gets it
      rmSync(own, { force: true });
    }
  } catch {
    // It is gone already.
  }
}
