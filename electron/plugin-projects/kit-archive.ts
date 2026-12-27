import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import { userEnvironment } from '../../shared/node/program-search';
import { runProgram, TAR } from './run-program';

/** What Drey needs to know of its dev kit before it makes anything. */
export interface KitFacts {
  readonly electron: string;
  /** Names the set of packages a new plugin installs. */
  readonly packages: string;
}

const TOP = 'drey-dev-kit';
const PARTS = ['kit.json', 'starter/package-lock.json'];

/** The dev kit that lies beside this Drey, an archive. A development version finds the one `npm run build:dev-kit` made. */
export class KitArchive {
  private read: { readonly state: string; readonly facts: Promise<KitFacts> } | null = null;

  constructor(readonly file: string) {}

  get exists(): boolean {
    return existsSync(this.file);
  }

  async facts(): Promise<KitFacts> {
    const { size, mtimeMs } = await stat(this.file);
    const state = `${size} ${mtimeMs}`;
    if (this.read?.state !== state) {
      this.read = { state, facts: this.unpacked(PARTS, async (folder) => {
        const [kit, lock] = await Promise.all(PARTS.map((name) => readFile(path.join(folder, name), 'utf8')));
        return { electron: (JSON.parse(kit!) as { electron: string }).electron, packages: createHash('sha256').update(lock!).digest('hex') };
      }) };
    }
    return this.read.facts;
  }

  /** Gives `use` the kit's own command, `use-drey.mjs`. */
  withCommand<T>(use: (file: string) => Promise<T>): Promise<T> {
    return this.unpacked(['use-drey.mjs'], (folder) => use(path.join(folder, 'use-drey.mjs')));
  }

  private async unpacked<T>(names: readonly string[], use: (folder: string) => Promise<T>): Promise<T> {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'drey-kit-'));
    try {
      await runProgram(TAR, ['-xf', this.file, '-C', folder, ...names.map((name) => `${TOP}/${name}`)], { cwd: folder, env: userEnvironment(), signal: new AbortController().signal });
      return await use(path.join(folder, TOP));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}
