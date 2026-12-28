import * as path from 'node:path';
import { NoteLocks } from '../../note-history/note-locks';
import { MEMORY_DIR } from '../memory-entry';
import type { MemoryAlone } from './memory-store';
import { projectMemoryLock } from './project-entries';

/** A hook of the repository may run for long, and the next commit waits for it instead of being left out. */
const COMMIT_WAIT_MS = 5 * 60_000;
const COMMIT_STALE_MS = 10 * 60_000;

export interface MemoryCommitsDeps {
  /** git in a folder: what it prints; rejects when it refuses. */
  readonly git: (cwd: string, args: readonly string[]) => Promise<string>;
  /** The folder of the locks both programs take. */
  readonly locks: string;
  /** The lock the memory's own writes take. */
  readonly alone: MemoryAlone;
  readonly log: (message: string) => void;
}

/**
 * Where a project's main folder is a git working tree, each change of its memory is one commit of the memory folder
 * alone (ADR-0127): agents work in other checkouts of it and find only what is committed. What the owner staged stays
 * staged. The commits of Drey and Drey Service take turns, and the memory itself is held only while git reads its files,
 * never while a hook runs. A commit git refuses leaves the files as they are written, for the next one to take along.
 */
export class MemoryCommits {
  private readonly turns: NoteLocks;

  constructor(private readonly deps: MemoryCommitsDeps) {
    this.turns = new NoteLocks(deps.locks, { waitMs: COMMIT_WAIT_MS, staleMs: COMMIT_STALE_MS });
  }

  async commit(main: string, message: string): Promise<void> {
    const { git, alone, log } = this.deps;
    if ((await git(main, ['rev-parse', '--is-inside-work-tree']).catch(() => '')).trim() !== 'true') {
      return;
    }
    const lock = projectMemoryLock(path.join(main, ...MEMORY_DIR.split('/')));
    try {
      await this.turns.forName(`commit:${lock}`, async () => {
        const staged = await alone(lock, async () => {
          await git(main, ['add', '-A', '--', MEMORY_DIR]);
          return git(main, ['diff', '--cached', '--name-only', '--', MEMORY_DIR]);
        });
        if (staged.trim() !== '') {
          await git(main, ['commit', '-q', '-m', message, '--', MEMORY_DIR]);
        }
      });
    } catch (error) {
      log(`the memory in ${main} is written, but not committed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
