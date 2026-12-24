/**
 * One cross-process lock as one file, the boot claim's pattern
 * (`service-boot.ts` `claimBoot`): created exclusively (`wx`), naming its
 * holder's pid, host and time. A lock whose holder is gone — its pid no longer
 * runs on this host — or that is older than `staleMs` is stale and broken; the
 * age rule also covers a pid the OS has given to another program since the
 * crash, and a holder hung far past any write.
 */
import { randomBytes } from 'node:crypto';
import { promises as fsp, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import * as path from 'node:path';
import { takeStaleAway } from '../stale-file';

interface LockHolder {
  readonly pid: number;
  readonly host: string;
  readonly at: number;
  readonly token: string;
}

export interface LockFileOptions {
  /** A lock older than this is broken whoever holds it, and so is one dated as far ahead of the clock (it was set back). */
  readonly staleMs: number;
  readonly now?: () => number;
  /** Whether `pid` runs on this host; default `process.kill(pid, 0)`. */
  readonly alive?: (pid: number) => boolean;
}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code;

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return codeOf(error) === 'EPERM';
  }
}

/**
 * Windows: a lock file just unlinked by its holder can refuse a new create for a moment ("delete pending"); the
 * caller's wait bounds the retries, so a folder that stays refused ends as an unavailable lock, never a hang.
 */
const BUSY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** How often a lock is let go of while another program holds its file for a moment. */
const RELEASE_TRIES = 5;
const RELEASE_PAUSE_MS = 40;

export class LockFile {
  private token: string | null = null;
  /** The token of a lock this object let go of and could not remove: it is nobody's. */
  private left: string | null = null;

  constructor(
    private readonly file: string,
    private readonly options: LockFileOptions,
  ) {}

  /** Takes the lock if it is free or stale; false while a live holder has it. Throws when the folder is unusable. */
  async tryTake(): Promise<boolean> {
    const holder: LockHolder = { pid: process.pid, host: hostname(), at: this.now(), token: randomBytes(8).toString('hex') };
    try {
      const handle = await fsp.open(this.file, 'wx');
      try {
        await handle.writeFile(JSON.stringify(holder), 'utf8');
      } finally {
        await handle.close();
      }
      this.token = holder.token;
      return true;
    } catch (error) {
      return this.afterRefusal(error);
    }
  }

  /** Lets go of a lock this object took; a lock someone broke meanwhile is left alone. */
  async release(): Promise<void> {
    const token = this.token;
    this.token = null;
    for (let tries = 0; token !== null && tries < RELEASE_TRIES; tries++) {
      const text = await fsp.readFile(this.file, 'utf8').catch((error: unknown) => (codeOf(error) === 'ENOENT' ? '' : null));
      if (text !== null && parseHolder(text)?.token !== token) {
        return;
      }
      if (text !== null && (await fsp.rm(this.file, { force: true }).then(() => true, () => false))) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RELEASE_PAUSE_MS));
    }
    this.left = token;
  }

  private async afterRefusal(error: unknown): Promise<boolean> {
    const code = codeOf(error);
    if (code === 'ENOENT') {
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      return false;
    }
    if (code === 'EEXIST') {
      await this.breakIfStale();
      return false;
    }
    if (code !== undefined && BUSY_CODES.has(code) && process.platform === 'win32') {
      return false;
    }
    throw error;
  }

  /** Removes the lock when its holder is gone or it is too old; a lock that changed while looked at stays. */
  private async breakIfStale(): Promise<void> {
    const seen = await fsp.readFile(this.file, 'utf8').catch(() => null);
    if (seen === null || !(await this.isStale(seen))) {
      return;
    }
    takeStaleAway(this.file, () => readFileSync(this.file, 'utf8') === seen);
  }

  private async isStale(text: string): Promise<boolean> {
    const holder = parseHolder(text);
    if (holder === null) {
      // Created, not yet written (the holder is between `open` and `writeFile`): only age breaks it.
      const stat = await fsp.stat(this.file).catch(() => null);
      return stat !== null && Math.abs(this.now() - stat.mtimeMs) > this.options.staleMs;
    }
    if (holder.token === this.left || Math.abs(this.now() - holder.at) > this.options.staleMs) {
      return true;
    }
    return holder.host === hostname() && !(this.options.alive ?? pidAlive)(holder.pid);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

function parseHolder(text: string): LockHolder | null {
  try {
    const value = JSON.parse(text) as Partial<LockHolder>;
    return typeof value.pid === 'number' && typeof value.at === 'number' && typeof value.token === 'string' && typeof value.host === 'string'
      ? (value as LockHolder)
      : null;
  } catch {
    return null;
  }
}
