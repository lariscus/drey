import type { Stats } from 'node:fs';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import type { MinimalFsWatcher, VaultWatchEventKind } from './folder-watch';
import type { WatchedContent } from './vault-listing';
import type { VaultScanRules } from './vault-scan-rules';

/** How long a path has to be quiet before it counts, and before its second look: OneDrive and others write in pieces. */
const QUIET_MS = 400;
const STEP_MS = 100;

interface Heard {
  readonly rel: string;
  due: number;
  /** How often it appeared or went: twice, and gone, is a file that was only there in between. */
  renames: number;
  seen?: string;
}

type Emit = (kind: VaultWatchEventKind, rel: string, stats?: Stats) => void;

/**
 * One handle on the root of a vault's folder, for everything in it: Windows tells of the whole tree by it. A handle per
 * folder, as chokidar takes them, would keep every other program from renaming a folder that has folders in it, the
 * root included. What the scan rules and git leave out is dropped by its name.
 *
 * Windows names what changed, not what it was, and a folder that comes or goes is one event: the notes and folders
 * that are known tell the rest.
 */
export class RecursiveFsWatcher implements MinimalFsWatcher {
  private readonly listeners = new Map<string, ((...args: unknown[]) => void)[]>();
  private readonly heard = new Map<string, Heard>();
  private readonly handle: fs.FSWatcher | null = null;
  private readonly identity: Promise<string>;
  private content: KnownContent | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly root: string,
    private readonly rules: VaultScanRules,
    prepared: Promise<WatchedContent>,
  ) {
    this.identity = identityOf(root);
    let failure: unknown = null;
    try {
      this.handle = fs.watch(root, { recursive: true }, (event, name) => this.hear(event, name));
      this.handle.on('error', (error) => this.fail(error));
    } catch (error) {
      failure = error;
    }
    void Promise.all([prepared, this.identity]).then(
      ([content]) => (failure === null ? this.begin(content) : this.fail(failure)),
      (error: unknown) => this.fail(error),
    );
  }

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  close(): Promise<void> {
    this.closed = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.handle?.close();
    return Promise.resolve();
  }

  private begin(content: WatchedContent): void {
    if (this.closed) {
      return;
    }
    this.content = new KnownContent(this.root, this.rules, content, (kind, rel, stats) => this.emit(kind, path.join(this.root, rel), stats));
    this.emit('ready');
    this.arm();
  }

  private hear(event: string, name: string | null): void {
    if (this.closed) {
      return;
    }
    if (name === null) {
      this.emit('missed'); // more at once than Windows keeps
      return;
    }
    if (path.isAbsolute(name)) {
      this.fail(new Error('The folder is gone.')); // told without end while the handle is open
      return;
    }
    const rel = name.replace(/\\/g, '/');
    if (this.rules.hidesPath(path.join(this.root, rel)) || this.content?.isIgnored(rel) === true) {
      return;
    }
    const entry = this.heard.get(rel) ?? { rel, due: 0, renames: 0 };
    entry.due = Date.now() + QUIET_MS;
    entry.renames += event === 'rename' ? 1 : 0;
    delete entry.seen;
    this.heard.set(rel, entry);
    this.arm();
  }

  private arm(): void {
    if (this.timer === null && this.content !== null && this.heard.size > 0 && !this.closed) {
      this.timer = setTimeout(() => void this.look(), STEP_MS);
    }
  }

  private async look(): Promise<void> {
    try {
      if ((await identityOf(this.root)) !== (await this.identity)) {
        throw new Error('The folder is another one now.');
      }
      const now = Date.now();
      for (const entry of [...this.heard.values()].filter(({ due }) => due <= now)) {
        await this.settle(entry);
      }
    } catch (error) {
      this.fail(error);
    }
    this.timer = null;
    this.arm();
  }

  /** Tells of a path that looks the same twice; one that was heard of again meanwhile waits on. */
  private async settle(entry: Heard): Promise<void> {
    const { rel, due, renames } = entry;
    const stats = this.content!.isIgnored(rel) ? 'ignored' : await this.statOf(rel, renames > 0);
    const seen = typeof stats === 'string' ? stats : `${stats.size}:${stats.mtimeMs}`;
    if (this.closed || entry.due !== due) {
      return;
    }
    if (typeof stats !== 'string' && stats.isFile() && entry.seen !== seen) {
      entry.seen = seen;
      return;
    }
    this.heard.delete(rel);
    if (stats === 'gone') {
      this.content!.left(rel, renames);
    } else if (typeof stats !== 'string') {
      await (stats.isDirectory() ? (renames > 0 ? this.content!.folderCame(rel) : undefined) : this.content!.fileCame(rel, stats));
    }
  }

  private async statOf(rel: string, named: boolean): Promise<Stats | 'gone'> {
    const file = path.join(this.root, rel);
    try {
      const stats = await fsp.lstat(file);
      // The disk finds a file by its old spelling too, once only the case of its name changed.
      const real = named && !stats.isSymbolicLink() ? path.basename(fs.realpathSync.native(file)) : path.basename(rel);
      return real === path.basename(rel) || real.toLowerCase() !== path.basename(rel).toLowerCase() ? stats : 'gone';
    } catch {
      return 'gone';
    }
  }

  private fail(error: unknown): void {
    if (!this.closed) {
      void this.close();
      this.emit('error', error);
    }
  }

  private emit(event: string, ...args: unknown[]): void {
    this.listeners.get(event)?.forEach((listener) => listener(...args));
  }
}

/** The folder itself, whatever name it has: under an old name another one may lie by now. */
async function identityOf(root: string): Promise<string> {
  const { dev, ino } = await fsp.stat(root, { bigint: true });
  return `${dev}:${ino}`;
}

/** The notes and folders of the vault as far as they were told, and what a change of one of them means. */
class KnownContent {
  private readonly notes: Set<string>;
  private readonly folders: Set<string>;
  readonly isIgnored: (rel: string) => boolean;

  constructor(
    private readonly root: string,
    private readonly rules: VaultScanRules,
    { notes, folders, isIgnored }: WatchedContent,
    private readonly emit: Emit,
  ) {
    this.notes = new Set(notes);
    this.folders = new Set(folders);
    this.isIgnored = isIgnored;
  }

  fileCame(rel: string, stats: Stats): void {
    if (/\.md$/i.test(rel)) {
      this.notes.add(rel);
    }
    this.emit('change', rel, stats);
  }

  /** A folder of this name is there: new, moved here, or another one than before. */
  async folderCame(rel: string): Promise<void> {
    const before = under(this.notes, rel);
    this.forget(rel);
    this.folders.add(rel);
    this.emit('addDir', rel);
    if (!this.isIgnored(`${rel}/any`)) {
      await this.readInto(rel);
    }
    before.filter((note) => !this.notes.has(note)).forEach((note) => this.emit('unlink', note));
  }

  left(rel: string, renames: number): void {
    if (this.folders.has(rel)) {
      under(this.notes, rel).forEach((note) => this.emit('unlink', note));
      this.forget(rel);
      this.emit('unlinkDir', rel);
    } else if (this.notes.delete(rel) || renames % 2 === 1) {
      this.emit('unlink', rel);
    }
  }

  private async readInto(folder: string): Promise<void> {
    const entries = await fsp.readdir(path.join(this.root, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const rel = `${folder}/${entry.name}`;
      const fullPath = path.join(this.root, rel);
      if (this.rules.hidesEntry({ name: entry.name, atRoot: false, fullPath })) {
        continue;
      }
      if (entry.isDirectory()) {
        this.folders.add(rel);
        if (!this.isIgnored(`${rel}/any`)) {
          await this.readInto(rel);
        }
      } else if (entry.isFile()) {
        const stats = await fsp.stat(fullPath).catch(() => null);
        if (stats !== null) {
          this.fileCame(rel, stats);
        }
      }
    }
  }

  private forget(folder: string): void {
    this.folders.delete(folder);
    for (const known of [this.notes, this.folders]) {
      under(known, folder).forEach((rel) => known.delete(rel));
    }
  }
}

const under = (known: ReadonlySet<string>, folder: string): string[] => [...known].filter((rel) => rel.startsWith(`${folder}/`));
