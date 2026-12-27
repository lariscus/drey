import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { readTarEntries } from '../../shared/node/tar-entries';

/** What Drey needs to know of its dev kit before it makes anything. */
export interface KitFacts {
  readonly electron: string;
  /** Names the set of packages a new plugin installs. */
  readonly packages: string;
}

const TOP = 'drey-dev-kit';
const COMMAND = 'use-drey.mjs';

/** The dev kit that lies beside this Drey, an archive. A development version finds the one `npm run build:dev-kit` made. */
export class KitArchive {
  private known: { readonly state: string; readonly facts: KitFacts } | null = null;

  constructor(readonly file: string) {}

  get exists(): boolean {
    return existsSync(this.file);
  }

  async facts(): Promise<KitFacts> {
    const { size, mtimeMs } = await stat(this.file);
    const state = `${size} ${mtimeMs}`;
    if (this.known?.state !== state) {
      const [kit, lock] = await this.read('kit.json', 'starter/package-lock.json');
      const { electron } = JSON.parse(kit!.toString('utf8')) as { electron: string };
      this.known = { state, facts: { electron, packages: createHash('sha256').update(lock!).digest('hex') } };
    }
    return this.known.facts;
  }

  /** Puts the kit's own command into `folder`; the answer is its file. */
  async commandIn(folder: string): Promise<string> {
    const [command] = await this.read(COMMAND);
    const file = path.join(folder, COMMAND);
    await writeFile(file, command!);
    return file;
  }

  /** Here and not by the `tar` of Windows, which cannot enter a folder whose name has signs outside its code page. */
  private async read(...names: readonly string[]): Promise<readonly Buffer[]> {
    const files = new Map<string, Buffer>();
    for (const { name, data } of readTarEntries(await promisify(gunzip)(await readFile(this.file)))) {
      files.set(name, data);
    }
    return names.map((name) => {
      const data = files.get(`${TOP}/${name}`);
      if (data === undefined) {
        throw new Error(`${path.basename(this.file)} has no ${name}.`);
      }
      return data;
    });
  }
}
