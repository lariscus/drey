import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { PackageContent } from '../../shared/agent-plugins';

/** The copy of a package as the owner agreed to it: the only form of it that is ever used. */
export interface AgreedPackage extends PackageContent {
  readonly folder: string;
  readonly agreedAt: number;
  readonly enabled: boolean;
  /** The name of its lasting folder (`PLUGIN_DATA`). A package of the same name that comes later gets another one. */
  readonly data: string;
  /** The servers whose calls run without a question. */
  readonly allowed: readonly string[];
  /** The folder with text from others the package lay in when he agreed. */
  readonly foreign?: string;
}

export interface AgreedStoreOptions {
  /** `<userData>/agent-plugins`: outside every vault, so no tool, program or sync that works on files of a vault reaches it. */
  readonly root: string;
  readonly replace: (file: string, text: string) => Promise<void>;
  readonly locks?: { forName<T>(name: string, task: () => Promise<T>): Promise<T> };
}

/**
 * The agreed packages, `<root>/agreed.json`. A file that cannot be read puts nothing into use and is not written over:
 * every change of it fails until it can be.
 */
export class AgreedStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: AgreedStoreOptions) {}

  async read(): Promise<readonly AgreedPackage[]> {
    let text: string;
    try {
      text = await fsp.readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw) || !raw.every(isAgreed)) {
      throw new Error(`${this.file} does not hold the agreed packages.`);
    }
    return raw;
  }

  /** One change at a time, in this process and across processes; answers what is kept afterwards. */
  change(make: (all: readonly AgreedPackage[]) => readonly AgreedPackage[]): Promise<readonly AgreedPackage[]> {
    const task = async (): Promise<readonly AgreedPackage[]> => {
      const next = make(await this.read());
      await fsp.mkdir(this.options.root, { recursive: true });
      await this.options.replace(this.file, JSON.stringify(next));
      return next;
    };
    const run = this.queue.then(() => this.options.locks?.forName('agent-plugins', task) ?? task());
    this.queue = run.catch(() => undefined);
    return run;
  }

  dataFolder({ data }: Pick<AgreedPackage, 'data'>): string {
    return path.join(this.options.root, 'data', data);
  }

  private get file(): string {
    return path.join(this.options.root, 'agreed.json');
  }
}

function isAgreed(value: unknown): value is AgreedPackage {
  const one = value as Partial<AgreedPackage> | null;
  const texts = [one?.name, one?.title, one?.folder, one?.data];
  return texts.every((text) => typeof text === 'string' && text !== '') && [one?.skills, one?.servers, one?.allowed].every(Array.isArray) && typeof one?.enabled === 'boolean' && typeof one.agreedAt === 'number';
}
