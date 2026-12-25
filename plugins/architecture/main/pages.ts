import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { PageReading, PlannedChange, ReadPage } from '../../../shared/architecture-change';

const PAGES = 'docs/architecture';
/** Beyond these a project has something else in this folder than pages somebody reads. */
const MOST = { pages: 2000, depth: 12, bytes: 1_000_000 };

export interface PageFile {
  readonly path: string;
  readonly text: string;
}

export function titleOf({ path: file, text }: PageFile): string {
  const heading = /^#[ \t]+\S.*$/m.exec(text)?.[0].slice(1).trim() ?? '';
  // From the end by hand: a pattern for it tries every sign of a long line again and again.
  let end = heading.length;
  while (heading[end - 1] === '#') {
    end -= 1;
  }
  return heading.slice(0, end).trim().replace(/[`*]/g, '') || path.posix.basename(file, '.md');
}

/** The architecture pages of a project as they lie in its folder. Reads only, and nothing a link leads out to. */
export class Pages {
  constructor(private readonly root: string) {}

  async all(): Promise<readonly PageFile[]> {
    const files = await this.listed();
    const read = await Promise.all(files.map(async (file) => ({ path: file, text: await this.read(file) })));
    return read.flatMap(({ path: file, text }) => (typeof text === 'string' ? [{ path: file, text }] : []));
  }

  /** What the check of a change asks for, read before it does: the pages it names, and all there are; null = too many to say that. */
  async forChange({ pages, asks }: PlannedChange): Promise<{ readonly pageOf: ReadPage; readonly all: readonly string[] | null }> {
    const all = await this.listed();
    const named = [...pages.map(({ page }) => page), ...asks.map(({ page }) => page).filter((page) => page !== '')];
    const read = new Map(await Promise.all([...new Set([...named, ...all])].map(async (file) => [file, await this.read(file)] as const)));
    return { pageOf: (file) => read.get(file) ?? null, all: all.length < MOST.pages ? all : null };
  }

  private async read(file: string): Promise<PageReading> {
    try {
      const [real, root] = await Promise.all([realpath(path.join(this.root, file)), realpath(this.root)]);
      const { size, isFile } = await stat(real).then((found) => ({ size: found.size, isFile: found.isFile() }));
      if (!real.startsWith(root + path.sep) || !isFile) {
        return { unread: 'it does not lie in the project' };
      }
      return size > MOST.bytes ? { unread: 'it is too large' } : await readFile(real, 'utf8');
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : { unread: 'the file could not be opened' };
    }
  }

  /** A link to a folder is not followed: its entry is no folder. */
  private async listed(): Promise<readonly string[]> {
    const found: string[] = [];
    const walk = async (folder: string, depth: number): Promise<void> => {
      const entries = await readdir(path.join(this.root, folder), { withFileTypes: true }).catch(() => []);
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const inside = `${folder}/${entry.name}`;
        if (found.length >= MOST.pages) {
          return;
        }
        if (entry.isDirectory() && depth < MOST.depth) {
          await walk(inside, depth + 1);
        } else if (entry.isFile() && /(?<!\.change)\.md$/i.test(entry.name)) {
          found.push(inside);
        }
      }
    };
    await walk(PAGES, 0);
    return found;
  }
}
