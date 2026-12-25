import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { AUTOSTART_LAUNCHER } from '../launch';
import { ELECTRON_FOLDER, UNFINISHED, runtimeFoldersOf } from './runtime-folders';
import { RuntimeUsers } from './runtime-users';

/** Another Drey may be about to start a service from what it has just written. */
const YOUNG_MS = 60 * 60_000;

export interface RuntimeCleaningDeps {
  readonly home: string;
  readonly users?: RuntimeUsers;
  readonly log: (message: string) => void;
  readonly now?: () => number;
}

/**
 * Removes the versions nobody uses. Only the running service does it, and there is one of a home. A version stays while
 * a process is noted as its user, while the start with Windows names it, while it is young, and while Windows holds one of its files.
 */
export class RuntimeCleaning {
  private readonly users: RuntimeUsers;

  constructor(private readonly deps: RuntimeCleaningDeps) {
    this.users = deps.users ?? new RuntimeUsers(deps.home);
  }

  /** Notes this process as the user of what it runs from, then cleans: now and every hour. Never rejects, since the service must not end over it. */
  async keep(files: readonly string[]): Promise<void> {
    setInterval(() => void this.round(files), YOUNG_MS).unref();
    await this.round(files);
  }

  /** Without the note nothing is removed: nobody could tell that this process needs its versions. */
  private async round(files: readonly string[]): Promise<void> {
    try {
      await this.users.enter(process.pid, files);
    } catch (error) {
      this.deps.log(`old versions stay in the runtime folder, this process could not be noted as a user: ${String(error)}`);
      return;
    }
    await this.clean();
  }

  async clean(): Promise<void> {
    try {
      const inUse = await this.users.versions();
      const launcher = await this.launcher();
      for (const version of await this.versions()) {
        if (!inUse.has(version.toLowerCase()) && !launcher.includes(version.toLowerCase()) && (await this.isOld(version))) {
          await this.remove(version);
        }
      }
    } catch (error) {
      this.deps.log(`old versions in the runtime folder were not looked through: ${String(error)}`);
    }
  }

  /** The script Windows starts at sign-in, in small letters; empty without one. */
  private async launcher(): Promise<string> {
    const file = path.join(this.deps.home, AUTOSTART_LAUNCHER);
    const text = await fsp.readFile(file, 'utf16le').catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? '' : Promise.reject(error)));
    return text.toLowerCase();
  }

  private async versions(): Promise<readonly string[]> {
    const { root, service, parts } = runtimeFoldersOf(this.deps.home);
    const programs = (await foldersIn(root)).filter((folder) => [ELECTRON_FOLDER, UNFINISHED].some((start) => path.basename(folder).startsWith(start)));
    const ofParts = await Promise.all((await foldersIn(parts)).map(foldersIn));
    return [...programs, ...(await foldersIn(service)), ...ofParts.flat()];
  }

  private async isOld(version: string): Promise<boolean> {
    const { mtimeMs } = await fsp.stat(version);
    return (this.deps.now ?? Date.now)() - mtimeMs > YOUNG_MS;
  }

  /** Renamed first: a folder with a program that runs refuses that, and half a version never bears a version's name. */
  private async remove(version: string): Promise<void> {
    const leaving = path.join(runtimeFoldersOf(this.deps.home).root, `${UNFINISHED}gone-${randomUUID()}`);
    try {
      await fsp.rename(version, leaving);
      await fsp.rm(leaving, { recursive: true, force: true });
      this.deps.log(`removed from the runtime folder, nobody uses it: ${version}`);
    } catch (error) {
      this.deps.log(`stays in the runtime folder: ${version}: ${String(error)}`);
    }
  }
}

/** Folders only: a link is nobody's version, and what it leads to is not the service's to remove. */
async function foldersIn(folder: string): Promise<string[]> {
  const entries = await fsp.readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(folder, entry.name));
}
