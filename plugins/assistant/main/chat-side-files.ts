/**
 * What Drey keeps on this machine beside a chat goes with the chat: the document text its last turn saw
 * (`document-seen-store.ts`, a copy of the note) and its turn manifests (`turn-manifest-store.ts`). Each file is named
 * from the vault and the chat's own path, so exactly those of the chat are removed when it is deleted and moved when it
 * is renamed or moved; a folder of chats takes the folder of the same path. Nothing is removed or overwritten for a chat
 * that is still there. The steps run one after the other, in the order they were reported.
 */
import * as path from 'node:path';
import type { SideFileDisk } from './side-file-disk';

/** A store with one file per chat. */
export interface ChatFileStore {
  readonly root: string;
  fileOf(vaultId: string, chatPath: string): string;
}

/** A chat note, or a folder of them, in its vault. */
export interface ChatPlace {
  readonly vaultId: string;
  readonly path: string;
}

export interface ChatSideFilesDeps {
  readonly stores: readonly ChatFileStore[];
  /** The notes of the vault, those below one folder when it is named; rejects when the vault cannot be read. */
  readonly notesIn: (vaultId: string, under?: string) => Promise<readonly string[]>;
  readonly disk: SideFileDisk;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

const isNote = (notePath: string): boolean => /\.md$/i.test(notePath);
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ChatSideFiles {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ChatSideFilesDeps) {}

  /** The chat note, or the folder, at `deleted` is gone. Never throws: what cannot be removed is a log line. */
  forget(vaultId: string, deleted: string): Promise<void> {
    return this.next(`what was kept for ${deleted} was not removed`, async () => {
      const gone = { vaultId, path: deleted };
      const targets = this.deps.stores.map((store) => this.targetIn(store, gone)).filter((target) => target !== null);
      const kept = await Promise.all(targets.map(async (target) => ((await this.deps.disk.exists(target)) ? [target] : [])));
      if (kept.flat().length > 0 && !(await this.present(gone))) {
        await Promise.all(kept.flat().map((target) => this.deps.disk.remove(target)));
      }
    });
  }

  /** The chat note, or the folder, was renamed or moved. Never throws: what cannot be moved stays, with a log line. */
  follow(from: ChatPlace, to: ChatPlace): Promise<void> {
    return this.next(`what was kept for ${from.path} did not move along`, async () => {
      if (isNote(from.path) !== isNote(to.path)) {
        return;
      }
      for (const store of this.deps.stores) {
        const source = this.targetIn(store, from);
        const target = this.targetIn(store, to);
        if (source !== null && target !== null && source !== target && (await this.deps.disk.exists(source))) {
          await this.moveKept(source, target, from);
        }
      }
    });
  }

  private next(failure: string, step: () => Promise<void>): Promise<void> {
    this.tail = this.tail.then(step).catch((error: unknown) => this.deps.log(`${failure}: ${messageOf(error)}`, 'warn'));
    return this.tail;
  }

  /**
   * A rename never lands on a note that is there, so a file at the new place is left from a chat that is gone and is
   * replaced. While a chat still stands at the old place this was no plain rename, and such a file stays.
   */
  private async moveKept(source: string, target: string, from: ChatPlace): Promise<void> {
    const { disk } = this.deps;
    const sameEntry = source.toLowerCase() === target.toLowerCase();
    if (sameEntry || !(await disk.exists(target))) {
      await disk.move(source, target);
      return;
    }
    const replace = !(await this.present(from));
    const files = isNote(from.path) ? [''] : await disk.filesIn(source);
    for (const file of files) {
      const [at, to] = [path.join(source, file), path.join(target, file)];
      if (replace || !(await disk.exists(to))) {
        await disk.move(at, to);
      } else {
        this.deps.log(`${to} belongs to another chat: ${at} stays`, 'warn');
      }
    }
    if (!isNote(from.path)) {
      await disk.prune(source);
    }
  }

  /** Whether the note, or a note of the folder, is in the vault after all: another program may have replaced it. */
  private async present({ vaultId, path: at }: ChatPlace): Promise<boolean> {
    if (!isNote(at)) {
      return (await this.deps.notesIn(vaultId, at)).length > 0;
    }
    const slash = at.lastIndexOf('/');
    const beside = await this.deps.notesIn(vaultId, slash === -1 ? undefined : at.slice(0, slash));
    return beside.some((note) => note.toLowerCase() === at.toLowerCase());
  }

  /** The file or folder in `store` that belongs to `place`; null when the path does not stay below the vault's folder. */
  private targetIn(store: ChatFileStore, { vaultId, path: at }: ChatPlace): string | null {
    const home = path.join(store.root, encodeURIComponent(vaultId));
    const target = isNote(at) ? store.fileOf(vaultId, at) : path.join(home, ...at.split('/'));
    const inside = path.relative(home, target);
    return inside === '' || inside.startsWith('..') || path.isAbsolute(inside) ? null : target;
  }
}
