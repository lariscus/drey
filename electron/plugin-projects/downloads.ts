/** What the packages of a new plugin and its Electron weigh, whether they are here, and how far a fetch of them is. */
import { existsSync } from 'node:fs';
import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import * as os from 'node:os';
import path from 'node:path';
import type { KitFacts } from './kit-archive';

/** The packages, as npm fetched them for a new plugin on an empty cache; the registry tells no sizes beforehand. */
export const PACKAGE_BYTES = 78_000_000;
/** The program of Electron 44 for Windows x64; other versions and systems differ by a few percent. */
export const ELECTRON_BYTES = 158_000_000;

const NOTE = 'fetched.json';

/** The sets of packages npm has fetched for Drey on this computer, so that their size is told only once. */
export class FetchedNote {
  constructor(private readonly tools: string) {}

  async holds(packages: string): Promise<boolean> {
    return (await this.read()).includes(packages);
  }

  async add(packages: string): Promise<void> {
    if (!(await this.holds(packages))) {
      await mkdir(this.tools, { recursive: true });
      await writeFile(path.join(this.tools, NOTE), JSON.stringify([packages]));
    }
  }

  private async read(): Promise<readonly unknown[]> {
    try {
      const found: unknown = JSON.parse(await readFile(path.join(this.tools, NOTE), 'utf8'));
      return Array.isArray(found) ? found : [];
    } catch {
      return [];
    }
  }
}

/** Where Electron's own installer keeps what it fetched. */
function electronCache(env: NodeJS.ProcessEnv): string {
  const local = process.platform === 'win32' ? path.join(env['LOCALAPPDATA'] ?? path.join(os.homedir(), 'AppData', 'Local'), 'electron', 'Cache') : path.join(env['XDG_CACHE_HOME'] ?? path.join(os.homedir(), '.cache'), 'electron');
  return env['electron_config_cache'] ?? local;
}

export async function hasElectron(version: KitFacts['electron'], env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const cache = electronCache(env);
  const folders = await readdir(cache).catch((): string[] => []);
  return folders.some((folder) => existsSync(path.join(cache, folder, `electron-v${version}-${process.platform}-${process.arch}.zip`)));
}

interface LockEntry {
  readonly resolved?: string;
  readonly os?: readonly string[];
  readonly cpu?: readonly string[];
}

/** How many packages npm fetches for this computer. */
export function packageCount(lock: string): number {
  const { packages } = JSON.parse(lock) as { packages: Record<string, LockEntry> };
  const fits = (wanted: readonly string[] | undefined, own: string): boolean => wanted === undefined || wanted.includes(own) || (wanted.every((one) => one.startsWith('!')) && !wanted.includes(`!${own}`));
  return Object.values(packages).filter((entry) => entry.resolved !== undefined && fits(entry.os, process.platform) && fits(entry.cpu, process.arch)).length;
}

/** Whether a line of npm says that a package was fetched. Its lines about the cache come for every package before the first fetch. */
export const isPackageLine = (line: string): boolean => /^npm http fetch GET 200 .*\.tgz /.test(line);

/** Tells the size of the largest file below `folder` now and then: Electron's installer says nothing while it fetches. */
export function watchLargest(folder: string, tell: (bytes: number) => void, every = 500): () => void {
  const look = async (): Promise<void> => {
    const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
    const sizes = await Promise.all(found.filter((one) => one.isFile()).map((one) => stat(path.join(one.parentPath, one.name)).then(({ size }) => size, () => 0)));
    tell(Math.max(0, ...sizes));
  };
  const timer = setInterval(() => void look(), every);
  return () => clearInterval(timer);
}
