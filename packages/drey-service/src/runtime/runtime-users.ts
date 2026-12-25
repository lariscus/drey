import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { processAlive } from '../boot-claim';
import { runtimeFoldersOf, versionOf } from './runtime-folders';

/**
 * Who runs from the runtime folder: one file for each process, `users/<pid>.json`, with the versions it needs. A number
 * that Windows gave to another program meanwhile keeps a version too long, never too short.
 */
export class RuntimeUsers {
  private readonly folder: string;

  constructor(
    private readonly home: string,
    private readonly alive: (pid: number) => boolean = processAlive,
  ) {
    this.folder = runtimeFoldersOf(home).users;
  }

  /** The process needs the versions these files belong to, until it ends. */
  async enter(pid: number, files: readonly string[]): Promise<void> {
    const versions = [...new Set(files.flatMap((file) => versionOf(this.home, file) ?? []))];
    await fsp.mkdir(this.folder, { recursive: true });
    await fsp.writeFile(path.join(this.folder, `${pid}.json`), JSON.stringify({ versions }));
  }

  /** The versions in use, in small letters. Rejects when a file of a running process cannot be read: then nothing may go. */
  async versions(): Promise<ReadonlySet<string>> {
    const inUse = new Set<string>();
    for (const name of await fsp.readdir(this.folder).catch(() => [])) {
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
}
