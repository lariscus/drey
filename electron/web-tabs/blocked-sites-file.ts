/**
 * The owner's list of blocked sites as a plain text file beside Drey's other data. It is read anew at each question, so
 * a change holds from the next one. Whatever is wrong with the file closes everything: it is gone, it cannot be read,
 * it holds something else than text.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { parseBlockedSites, type BlockedList, type ListFault } from '../../packages/web-tools/src/index';
import type { BlockedSitesState } from '../../shared/ipc-api';

export const BLOCKED_SITES_FILE = 'blocked-sites.txt';
/** Says that the list was made once: a list that is missing afterwards was taken away, and is not made anew unasked. */
const MADE_FILE = 'blocked-sites.made';

const FIRST_TEXT = [
  '# Sites the Assistant never reads, one per line, for example: ferries.example',
  '# An entry also covers everything in front of it, such as my.ferries.example. After # stands a comment.',
  '',
  '',
].join('\n');

/** Far above any list written by hand. */
const MOST_BYTES = 1024 * 1024;
const UNREADABLE: ListFault = { fault: 'unreadable' };

const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException | null)?.code ?? '';

export class BlockedSitesFile {
  readonly file: string;
  private readonly made: string;
  private making: Promise<void> | null = null;
  /** The last text and what it says, so that a page's many questions parse it once. */
  private last: { readonly text: string; readonly list: BlockedList } | null = null;

  constructor(folder: string) {
    this.file = path.join(folder, BLOCKED_SITES_FILE);
    this.made = path.join(folder, MADE_FILE);
  }

  /** Never rejects. */
  async list(): Promise<BlockedList> {
    try {
      await (this.making ??= this.make());
      return await this.read();
    } catch (error) {
      this.making = null;
      return codeOf(error) === 'ENOENT' ? { fault: 'gone' } : UNREADABLE;
    }
  }

  async state(): Promise<BlockedSitesState> {
    const list = await this.list();
    return 'sites' in list ? { count: list.sites.size } : list;
  }

  /** Opens the file in the owner's program for text, made anew when it is gone; answers whether it went out. */
  async open(openFile: (file: string) => Promise<string>): Promise<boolean> {
    try {
      await this.writeNew(this.file, FIRST_TEXT);
      return (await openFile(this.file)) === '';
    } catch {
      return false;
    }
  }

  private async make(): Promise<void> {
    const before = await fsp.stat(this.made).then(
      () => true,
      (error: unknown) => (codeOf(error) === 'ENOENT' ? false : Promise.reject(error instanceof Error ? error : new Error(String(error)))),
    );
    if (!before) {
      await this.writeNew(this.file, FIRST_TEXT);
      await this.writeNew(this.made, '');
    }
  }

  private async writeNew(file: string, text: string): Promise<void> {
    await fsp.writeFile(file, text, { flag: 'wx' }).catch((error: unknown) => (codeOf(error) === 'EEXIST' ? undefined : Promise.reject(error instanceof Error ? error : new Error(String(error)))));
  }

  private async read(): Promise<BlockedList> {
    const handle = await fsp.open(this.file, 'r');
    try {
      const { size } = await handle.stat();
      // An editor that saves empties the file first: nothing at all is a file half written, and not an empty list.
      if (size === 0 || size > MOST_BYTES) {
        return UNREADABLE;
      }
      const bytes = await handle.readFile();
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      // eslint-disable-next-line no-control-regex -- a file with these is no text (UTF-16 has one in every letter)
      if (bytes.length !== size || /[\u0000-\u0008\u000e-\u001f]/.test(text)) {
        return UNREADABLE;
      }
      if (this.last?.text !== text) {
        this.last = { text, list: parseBlockedSites(text) };
      }
      return this.last.list;
    } finally {
      await handle.close();
    }
  }
}
