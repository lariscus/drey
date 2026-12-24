import { app } from 'electron';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import type { SessionBackup, SessionBackupBase, SessionBackupMeta } from '../../shared/ipc-api';
import { atomicWriteFile, atomicWriteFileSync } from '../safe-file';

/**
 * A flat directory of plain-text backups under the OS user-data dir
 * (`<userData>/session-backups/`), one text per id (ADR-0043).
 *
 * It holds the text of editor tabs that have nothing on disk to reload
 * from on the next launch: a never-saved scratch tab, or unsaved edits to
 * a real file. The session layout / tab list itself lives in the
 * renderer's `localStorage` (like the dock layout) -- only this content
 * needs a real file, because it can be large and must not be lost.
 *
 *   <id>.txt         the unsaved text
 *   <id>.base.json   the state of the file it was typed over, and the path of a file outside the vaults
 *
 * The text is written first: a crash between the two leaves an older base,
 * which asks once too often, never once too little.
 *
 * `id` is always a renderer-minted UUID; every entry point re-validates it
 * so a crafted id can't escape the directory. Writes and deletions run one
 * after another, so an older text never lands on a newer one.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SessionBackupStore {
  private readonly dir = path.join(app.getPath('userData'), 'session-backups');
  private queue: Promise<unknown> = Promise.resolve();
  /** What each `<id>.base.json` holds: it changes only with a save, the text with every key. */
  private readonly metas = new Map<string, string>();
  /** What was asked for and is not on disk yet, the newest per copy. */
  private readonly waiting = new Map<string, { readonly content: string; readonly meta: string }>();

  private file(id: string): string | null {
    return UUID.test(id) ? path.join(this.dir, `${id}.txt`) : null;
  }

  private metaFile(id: string): string {
    return path.join(this.dir, `${id}.base.json`);
  }

  write(id: string, content: string, meta: SessionBackupMeta = {}): Promise<void> {
    const file = this.file(id);
    if (!file) {
      return Promise.resolve();
    }
    const asked = { content, meta: JSON.stringify(meta) };
    this.waiting.set(id, asked);
    return this.inTurn(async () => {
      try {
        await fsp.mkdir(this.dir, { recursive: true });
        await atomicWriteFile(file, content);
        await this.writeMeta(id, asked.meta);
      } finally {
        if (this.waiting.get(id) === asked) {
          this.waiting.delete(id);
        }
      }
    });
  }

  /** Writes at once what still waits its turn. Only for the end of the process: it blocks, and it goes past the queue. */
  finishWrites(): void {
    for (const [id, { content, meta }] of this.waiting) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
        atomicWriteFileSync(path.join(this.dir, `${id}.txt`), content);
        atomicWriteFileSync(this.metaFile(id), meta);
      } catch {
        // The next copy may still fit; there is nobody left to tell.
      }
    }
  }

  private async writeMeta(id: string, meta: string): Promise<void> {
    if (this.metas.get(id) === meta) {
      return;
    }
    await atomicWriteFile(this.metaFile(id), meta);
    this.metas.set(id, meta);
  }

  async read(id: string): Promise<SessionBackup | null> {
    const file = this.file(id);
    if (!file) {
      return null;
    }
    try {
      const { mtimeMs } = await fsp.stat(file);
      return { content: await fsp.readFile(file, 'utf8'), savedMs: mtimeMs, ...(await this.readMeta(id)) };
    } catch {
      return null;
    }
  }

  /** Nothing where it is missing (a copy of an older Drey) or damaged: the text alone is judged by its time. */
  private async readMeta(id: string): Promise<SessionBackupMeta> {
    try {
      const meta = JSON.parse(await fsp.readFile(this.metaFile(id), 'utf8')) as { base?: Partial<SessionBackupBase>; external?: unknown };
      const { base, external } = meta;
      return {
        ...(typeof base?.modifiedMs === 'number' && typeof base.content === 'string' ? { base: { modifiedMs: base.modifiedMs, content: base.content } } : {}),
        ...(typeof external === 'string' ? { external } : {}),
      };
    } catch {
      return {};
    }
  }

  async list(): Promise<string[]> {
    try {
      const names = await fsp.readdir(this.dir);
      return names
        .filter((n) => n.endsWith('.txt'))
        .map((n) => n.slice(0, -4))
        .filter((id) => UUID.test(id));
    } catch {
      return [];
    }
  }

  delete(ids: string[]): Promise<void> {
    ids.forEach((id) => this.waiting.delete(id));
    return this.inTurn(async () => {
      await Promise.all(
        ids.map(async (id) => {
          const file = this.file(id);
          if (file) {
            this.metas.delete(id);
            await fsp.rm(file, { force: true });
            await fsp.rm(this.metaFile(id), { force: true });
          }
        }),
      );
    });
  }

  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }
}
