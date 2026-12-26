import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { processAlive } from '../boot-claim';
import { runtimeFoldersOf, versionOf } from './runtime-folders';

/**
 * Who runs from the runtime folder, with the versions needed: `users/<pid>.json` for the service itself, and
 * `users/<pid>.<note>.json` for each note about a process a part started. A number that Windows gave to another program
 * meanwhile keeps a version too long, never too short.
 *
 * One object for a service: noting and cleaning take turns in it ({@link alone}).
 */
export class RuntimeUsers {
  private readonly folder: string;
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly home: string,
    private readonly alive: (pid: number) => boolean = processAlive,
  ) {
    this.folder = runtimeFoldersOf(home).users;
  }

  /** Runs `work` when everything asked for before is done. Not from inside another turn: it would wait for itself. */
  alone<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.last.then(work);
    this.last = turn.catch(() => undefined);
    return turn;
  }

  /** The service needs the versions these files belong to, until it ends; in place of what it noted before. */
  async enter(pid: number, files: readonly string[]): Promise<void> {
    const versions = files.flatMap((file) => versionOf(this.home, file) ?? []);
    await this.alone(() => this.note(`${pid}.json`, versions));
  }

  /**
   * One more note for a process that runs from these files until it ends. False, and nothing is noted, when one of them
   * belongs to no version or is gone, or the process is. Rejects when the note cannot be written.
   */
  async keep(pid: number, files: readonly string[]): Promise<boolean> {
    const versions = files.flatMap((file) => versionOf(this.home, file) ?? []);
    if (files.length === 0 || versions.length !== files.length || !Number.isInteger(pid) || pid <= 0) {
      return false;
    }
    return this.alone(async () => {
      const there = await Promise.all(files.map((file) => fsp.stat(file).then(() => true, () => false)));
      if (there.includes(false) || !this.alive(pid)) {
        return false;
      }
      // A name of its own: it takes the place of no other note, and nobody removes it who saw the number unused before.
      await this.note(`${pid}.${randomUUID()}.json`, versions);
      return true;
    });
  }

  /** The versions in use, in small letters. Rejects when the notes of a running process cannot be read: then nothing may go. */
  async versions(): Promise<ReadonlySet<string>> {
    const inUse = new Set<string>();
    for (const name of await this.notes()) {
      const file = path.join(this.folder, name);
      if (!this.alive(Number.parseInt(name, 10))) {
        await fsp.rm(file, { force: true });
        continue;
      }
      const { versions } = JSON.parse(await fsp.readFile(file, 'utf8')) as { readonly versions: readonly string[] };
      versions.forEach((version) => inUse.add(version.toLowerCase()));
    }
    return inUse;
  }

  private notes(): Promise<readonly string[]> {
    return fsp.readdir(this.folder).catch((error: NodeJS.ErrnoException) => (error.code === 'ENOENT' ? [] : Promise.reject(error)));
  }

  private async note(name: string, versions: readonly string[]): Promise<void> {
    await fsp.mkdir(this.folder, { recursive: true });
    await fsp.writeFile(path.join(this.folder, name), JSON.stringify({ versions: [...new Set(versions)] }));
  }
}
