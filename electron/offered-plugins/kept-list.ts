import * as fs from 'node:fs';
import * as path from 'node:path';
import { atomicWriteFile } from '../safe-file';
import { readOfferedList, type OfferedEntry } from './offered-list';

export interface KnownList {
  readonly entries: readonly OfferedEntry[];
  /** The list as it was read, for the file. */
  readonly raw: unknown;
  /** Whether the last look brought the list. Without it nothing can be fetched, so nothing is offered. */
  readonly reachable: boolean;
}

const NOTHING: KnownList = { entries: [], raw: null, reachable: false };

/** The list Drey read last, so that the page draws at once and an installed plugin keeps its row without a connection. */
export class KeptList {
  constructor(private readonly file: string) {}

  async read(): Promise<KnownList> {
    try {
      const { list: raw, reachable } = JSON.parse(await fs.promises.readFile(this.file, 'utf8')) as { list?: unknown; reachable?: unknown };
      const entries = readOfferedList(raw);
      return entries === null ? NOTHING : { entries, raw, reachable: reachable === true };
    } catch {
      return NOTHING;
    }
  }

  async write({ raw, reachable }: KnownList): Promise<void> {
    await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
    await atomicWriteFile(this.file, JSON.stringify({ reachable, list: raw }));
  }
}
