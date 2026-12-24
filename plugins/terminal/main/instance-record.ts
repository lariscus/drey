import * as fs from 'node:fs';
import * as path from 'node:path';
import type { RecordedShell } from './leftover-shells';
import type { SpawnedShell } from './pty-host-client';

/**
 * This Drey's own shell record (D-334, owner decision 2026-12-19: option B). Every running Drey keeps one file in the
 * plugin's user-data folder (`<userData>/plugins/terminal/shells/<main pid>-<instance id>.jsonl`) that lists the
 * shells it has running now: one line each, the e2e record's shape (`leftover-shells.ts`). A shell that exits leaves
 * the file; a host crash does not empty it (its shells may outlive it). A clean quit removes the file once none of
 * its shells runs any more. What a Drey killed hard leaves is read by the next start (`start-sweep.ts`).
 *
 * The file is rewritten whole through a temporary file and a rename, so a reader sees the old or the new list, never
 * half of one; it never holds more than `MAX_SHELLS` lines. A failed write never fails a spawn.
 */

export const MAX_SHELLS = 256;
const RECORD_SUFFIX = '.jsonl';
const TEMP_SUFFIX = '.tmp';

export interface RecordFiles {
  mkdir(dir: string): void;
  write(file: string, text: string): void;
  rename(from: string, to: string): void;
  remove(file: string): void;
}

export const nodeRecordFiles: RecordFiles = {
  mkdir: (dir) => void fs.mkdirSync(dir, { recursive: true }),
  write: (file, text) => fs.writeFileSync(file, text, 'utf8'),
  rename: (from, to) => fs.renameSync(from, to),
  remove: (file) => fs.rmSync(file, { force: true }),
};

export interface InstanceRecordOptions {
  /** The record folder, `<userRoot>/terminal/shells`. */
  readonly dir: string;
  /** This Drey's main process (`process.pid`): a later start leaves the file alone while it runs. */
  readonly ownerPid: number;
  /** A fresh id per start, so two Dreys never share a file even with a reused pid. */
  readonly instanceId: string;
  /** This boot and machine (`machineIdentity`), written into every line: a later start drops a record of another. */
  readonly boot: number;
  readonly machine: string;
  readonly files?: RecordFiles;
  readonly alive?: (pid: number) => boolean;
  readonly now?: () => number;
  readonly log?: (message: string) => void;
}

/** The file name of an instance's record: `<owner pid>-<id>.jsonl` (`.tmp` while it is written). */
export function recordFileName(ownerPid: number, instanceId: string, temporary = false): string {
  return `${ownerPid}-${instanceId}${temporary ? TEMP_SUFFIX : RECORD_SUFFIX}`;
}

export class InstanceShellRecord {
  private readonly shells = new Map<string, RecordedShell>();
  private readonly files: RecordFiles;
  private readonly log: (message: string) => void;
  private failed = false;
  private closed = false;

  constructor(private readonly options: InstanceRecordOptions) {
    this.files = options.files ?? nodeRecordFiles;
    this.log = options.log ?? (() => undefined);
  }

  get file(): string {
    return path.join(this.options.dir, recordFileName(this.options.ownerPid, this.options.instanceId));
  }

  /** A shell the host started (`PtyHostClientOptions.onSpawned`); one without a host cannot be proven later. */
  added(shell: SpawnedShell): void {
    if (this.closed || shell.hostPid === undefined || shell.hostStartedAt === undefined) {
      return;
    }
    const now = this.options.now ?? Date.now;
    this.shells.set(shell.sessionId, {
      pid: shell.pid,
      hostPid: shell.hostPid,
      file: shell.file,
      startedAt: now(),
      requestedAt: shell.requestedAt,
      hostStartedAt: shell.hostStartedAt,
      boot: this.options.boot,
      machine: this.options.machine,
    });
    while (this.shells.size > MAX_SHELLS) {
      this.shells.delete(this.shells.keys().next().value as string);
    }
    this.save();
  }

  /** A shell that exited (the host reported it): it can no longer be left over. */
  ended(sessionId: string): void {
    if (!this.closed && this.shells.delete(sessionId)) {
      this.save();
    }
  }

  /** The recorded shells now, oldest first. */
  list(): RecordedShell[] {
    return [...this.shells.values()];
  }

  /**
   * A clean quit, after the host's tree was ended: the file goes unless one of its shells still runs, which the next
   * start then ends. True when the file is gone.
   */
  close(): boolean {
    this.closed = true;
    const alive = this.options.alive ?? (() => false);
    if (this.list().some((shell) => alive(shell.pid))) {
      return false;
    }
    try {
      this.files.remove(this.file);
      return true;
    } catch {
      return false;
    }
  }

  private save(): void {
    try {
      if (this.shells.size === 0) {
        this.files.remove(this.file);
        return;
      }
      this.files.mkdir(this.options.dir);
      const temp = path.join(this.options.dir, recordFileName(this.options.ownerPid, this.options.instanceId, true));
      this.files.write(temp, this.list().map((shell) => `${JSON.stringify(shell)}\n`).join(''));
      this.files.rename(temp, this.file);
    } catch (error) {
      if (!this.failed) {
        this.failed = true;
        this.log(`terminal: the shell record could not be written (${(error as Error).message}); a hard kill may leave shells behind`);
      }
    }
  }
}
