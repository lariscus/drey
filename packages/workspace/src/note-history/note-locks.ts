/**
 * The save lock (ADR-0060): one lock per note across every
 * process of this computer — Drey's own writes and Drey Service's (a phone's
 * save, a create) — so the conflict check and the replacement are one step.
 * The lock files live in a folder outside every vault (beside the note
 * history), named by a hash of the note's canonical path; nothing appears in
 * the vault, so neither a sync client nor git sees them.
 *
 * Inside one process the callers of one note queue in memory and the process
 * takes the lock file once per turn; a call made while the same process holds
 * that lock (a hook of the write itself) runs at once instead of waiting for
 * itself. The wait is bounded: past it the call fails with
 * {@link NoteLockUnavailableError} and nothing is written.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import * as path from 'node:path';
import { canonicalPath, lockNameOf } from './lock-identity';
import { LockFile, type LockFileOptions } from './lock-file';
import { NoteLockUnavailableError } from './note-lock-unavailable';

export interface NoteLocksOptions {
  /** How long a caller waits for a live holder; default 10 s. */
  readonly waitMs?: number;
  /** A lock older than this is broken; default 30 s, far past any write. */
  readonly staleMs?: number;
  readonly alive?: LockFileOptions['alive'];
}

const DEFAULT_WAIT_MS = 10_000;
const DEFAULT_STALE_MS = 30_000;
const MAX_POLL_MS = 25;

export class NoteLocks {
  private readonly held = new AsyncLocalStorage<ReadonlySet<string>>();
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    /** The lock folder, outside every vault. */
    readonly dir: string,
    private readonly options: NoteLocksOptions = {},
  ) {}

  /** Runs `task` holding the lock of the note file `file` (an absolute path). */
  async forFile<T>(file: string, task: () => Promise<T>): Promise<T> {
    return this.forName(`file:${await canonicalPath(file)}`, task);
  }

  /** Runs `task` holding the lock called `name` (the history's index of a vault). */
  forName<T>(name: string, task: () => Promise<T>): Promise<T> {
    const key = lockNameOf(name);
    if (this.held.getStore()?.has(key) === true) {
      return task();
    }
    const previous = this.queues.get(key) ?? Promise.resolve();
    const run = previous.then(() => this.crossProcess(key, task));
    const settled = run.catch(() => undefined);
    this.queues.set(key, settled);
    void settled.then(() => {
      if (this.queues.get(key) === settled) {
        this.queues.delete(key);
      }
    });
    return run;
  }

  private async crossProcess<T>(key: string, task: () => Promise<T>): Promise<T> {
    const lock = new LockFile(path.join(this.dir, `${key}.lock`), {
      staleMs: this.options.staleMs ?? DEFAULT_STALE_MS,
      ...(this.options.alive !== undefined ? { alive: this.options.alive } : {}),
    });
    await this.take(lock);
    try {
      const holding = new Set(this.held.getStore() ?? []);
      holding.add(key);
      return await this.held.run(holding, task);
    } finally {
      await lock.release();
    }
  }

  private async take(lock: LockFile): Promise<void> {
    const deadline = Date.now() + (this.options.waitMs ?? DEFAULT_WAIT_MS);
    for (let attempt = 0; ; attempt++) {
      let taken: boolean;
      try {
        taken = await lock.tryTake();
      } catch (error) {
        throw new NoteLockUnavailableError('folder', error);
      }
      if (taken) {
        return;
      }
      if (Date.now() >= deadline) {
        throw new NoteLockUnavailableError('held');
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(MAX_POLL_MS, 1 + attempt * 2)));
    }
  }
}
