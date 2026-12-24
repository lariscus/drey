/**
 * req-1012: one launcher at a time. Every command that changes the live home (start, try, accept, reject,
 * back, clear, dismiss) holds `<live home>/launcher.lock` from its first step to its last: created exclusively,
 * naming the holder's pid, its process start time and the command. A second launcher finds it and refuses with who
 * holds it. A lock whose holder is gone (or whose pid now runs something else) is stale: it is taken over.
 */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import { LAUNCHER_IMAGE } from './live-proc.mjs';

export class LauncherBusyError extends Error {
  constructor(holder) {
    super(`another launcher (pid ${holder.pid}) is running \`${holder.command}\` since ${holder.at}: wait until it ends`);
    this.code = 'busy';
    this.holder = holder;
  }
}

export class LauncherLock {
  /** `procs` answers `identity(pid)` and `running(record, image)`; `now` gives the time written. */
  constructor(root, { procs, now = () => new Date().toISOString(), pid = process.pid }) {
    this.file = path.join(root, 'launcher.lock');
    this.procs = procs;
    this.now = now;
    this.pid = pid;
  }

  /** The live holder `{ pid, processStart, command, at }`, or null (no lock, or a stale one). */
  holder() {
    let lock;
    try {
      lock = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return null;
    }
    return this.procs.running(lock, LAUNCHER_IMAGE) ? lock : null;
  }

  /** Takes the lock for `command`; throws {@link LauncherBusyError} while another launcher holds it. */
  acquire(command) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const mine = { pid: this.pid, processStart: this.procs.identity(this.pid)?.startedAt ?? null, command, at: this.now() };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let fd;
      try {
        fd = openSync(this.file, 'wx');
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error;
        }
        const holder = this.holder();
        if (holder !== null) {
          throw new LauncherBusyError(holder);
        }
        rmSync(this.file, { force: true });
        continue;
      }
      try {
        writeSync(fd, `${JSON.stringify(mine)}\n`);
      } finally {
        closeSync(fd);
      }
      return mine;
    }
    throw new Error('the launcher lock could not be taken');
  }

  /** Gives the lock up — only this launcher's own. */
  release() {
    try {
      const lock = JSON.parse(readFileSync(this.file, 'utf8'));
      if (lock.pid === this.pid) {
        rmSync(this.file, { force: true });
      }
    } catch {
      // gone already
    }
  }
}

/** Runs `fn` holding the lock for `command`; the lock goes with the command, and with the process should it die. */
export async function holding(lock, command, fn) {
  lock.acquire(command);
  const release = () => lock.release();
  process.once('exit', release);
  try {
    return await fn();
  } finally {
    process.removeListener('exit', release);
    release();
  }
}
