import * as crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { isExternalOpenPath, OUTSIDE_VAULTS_HISTORY_ID } from '../../../../shared/external-open';
import type { NoteHistoryEntry } from '../../../../shared/ipc/notes';
import { toLf } from '../../../../shared/line-endings';
import { DEFAULT_CHATS_DIR, isAutoSavePath } from '../../../../shared/structural-folders';
import { NOTE_FILE } from '../../../../shared/wikilinks';
import { findKey, hasLastIndex, mergeVersions, prune, readEntries, readIndexFile, writeIndexFile, type NoteHistoryLimits, type ReadForWriting, type ReplaceFile, type VaultIndex } from './history-files';
import type { NoteLocks } from './note-locks';

export type { NoteHistoryLimits, ReplaceFile } from './history-files';

export interface CaptureOptions {
  /**
   * The user's own saves: at most one version per {@link THROTTLE_MS}, so a
   * Ctrl+S habit does not fill the history. Every other writer (assistant,
   * MCP, replace, link update, conflict, a phone) is recorded each time.
   */
  readonly throttled?: boolean;
  /** A failure rejects instead of answering false: a phone's save is refused without its version. */
  readonly required?: boolean;
}

export interface NoteHistoryStoreOptions {
  /** `<userData>/history` of Drey; Drey Service gets it from Drey (`notes.history`). */
  readonly root: string;
  readonly limits: () => NoteHistoryLimits;
  /** The host's atomic replace. */
  readonly replace: ReplaceFile;
  /** The cross-process lock of a vault's index; absent: this process is the only writer (specs). */
  readonly locks?: NoteLocks;
  readonly now?: () => number;
}

/** Where the history lives and its limits, as Drey hands them to Drey Service (SDK 1.178). */
export interface NoteHistoryPlace extends NoteHistoryLimits {
  readonly root: string;
}

/** One version per file per window for throttled captures. */
export const THROTTLE_MS = 5 * 60 * 1000;
/** A note larger than this is not versioned. */
const MAX_BYTES = 2 * 1024 * 1024;

/** The history holds notes; of the files outside every vault each one Drey opens there, a text file too. */
const holds = (vaultId: string, relPath: string): boolean => NOTE_FILE.test(relPath) || (vaultId === OUTSIDE_VAULTS_HISTORY_ID && isExternalOpenPath(relPath));

/** One text to keep: the vault, the note, the text and what was about to replace it. */
export interface CapturedText {
  readonly vaultId: string;
  readonly relPath: string;
  readonly content: string;
  readonly origin: string;
  /** req-215: the crew run that writes; a run keeps one version per note, the text before its first write. */
  readonly run?: string;
}

interface HistoryMove {
  readonly fromVaultId: string;
  readonly fromRel: string;
  readonly toVaultId: string;
  readonly toRel: string;
}

/**
 * Local note history (milestone 60, ADR-0060): earlier versions of a note,
 * kept OUTSIDE the vault under `<root>/<vaultId>/` so nothing syncs and the
 * vault stays plain files.
 *
 *   <root>/<vaultId>/index.json          vault-relative path -> folder id
 *   <root>/<vaultId>/index.last.json     the same once more, for an index that is damaged
 *   <root>/<vaultId>/<id>/entries.json   the versions, oldest first
 *   <root>/<vaultId>/<id>/<entry>.md     one version's text
 *
 * Folder ids are random rather than a mirror of the note's path: a deep
 * note under `<userData>` would run into the Windows path limit, and a
 * rename is then one index edit instead of a folder move.
 *
 * Two processes write it — Drey and, for a phone's save, Drey Service (the
 * later change of ADR-0060) — so every change of a vault's files runs under
 * that vault's cross-process lock as well as this process's queue. The lock
 * files live in `<root>/.locks/`, a name no vault id takes. A failing store
 * never throws into its caller's write path unless the caller requires the
 * version.
 */
export class NoteHistoryStore {
  private queue: Promise<unknown> = Promise.resolve();
  private chatsDirOf: (vaultId: string) => string = () => DEFAULT_CHATS_DIR;

  constructor(private readonly options: NoteHistoryStoreOptions) {}

  get root(): string {
    return this.options.root;
  }

  /** The root and the limits now: what Drey hands Drey Service. */
  place(): NoteHistoryPlace {
    return { root: this.options.root, ...this.options.limits() };
  }

  /** Where a vault's chat notes live (req-599); the vault manager answers it once it exists. */
  setChatsDirs(chatsDirOf: (vaultId: string) => string): void {
    this.chatsDirOf = chatsDirOf;
  }

  /**
   * Records `content` as a version of `relPath`. Resolves to whether a
   * version was written: not for a non-note / auto-saved path, an
   * oversized or unchanged text, a throttled capture inside the window, or
   * with the history switched off.
   */
  capture(version: CapturedText, options: CaptureOptions = {}): Promise<boolean> {
    const { vaultId, relPath, content } = version;
    const limits = this.options.limits();
    if (!limits.enabled || !holds(vaultId, relPath) || isAutoSavePath(relPath, this.chatsDirOf(vaultId)) || Buffer.byteLength(content, 'utf-8') > MAX_BYTES) {
      return Promise.resolve(false);
    }
    const task = (): Promise<boolean> => this.locked(vaultId, () => this.captureNow(version, limits, options));
    return options.required === true ? this.runRequired(task) : this.run(task, false);
  }

  /** {@link capture}, answering whether the newest version is `content` now, one that was there already included. */
  async keep(version: CapturedText): Promise<boolean> {
    if (await this.capture(version)) {
      return true;
    }
    const [newest] = await this.list(version.vaultId, version.relPath);
    return newest !== undefined && (await this.read(version.vaultId, version.relPath, newest.id)) === version.content;
  }

  /** The versions of `relPath`, newest first. */
  list(vaultId: string, relPath: string): Promise<NoteHistoryEntry[]> {
    return this.run(async () => {
      const index = await this.readIndex(vaultId);
      const key = findKey(index, relPath);
      return key === null ? [] : (await readEntries(this.dirOf(vaultId, index[key]))).reverse();
    }, []);
  }

  /** The notes of a vault that have versions, by the path each had last. */
  paths(vaultId: string): Promise<readonly string[]> {
    return this.run(async () => Object.keys(await this.readIndex(vaultId)), []);
  }

  /** One version's text, or `null` when it is gone. */
  read(vaultId: string, relPath: string, entryId: string): Promise<string | null> {
    return this.run(async () => {
      if (!/^[a-z0-9-]+$/.test(entryId)) {
        return null;
      }
      const index = await this.readIndex(vaultId);
      const key = findKey(index, relPath);
      return key === null ? null : fsp.readFile(path.join(this.dirOf(vaultId, index[key]), `${entryId}.md`), 'utf-8').catch(() => null);
    }, null);
  }

  /**
   * Follows a rename / move: `fromRel` itself and everything under it (a
   * folder) keeps its history under the new path. Across vaults the
   * version folders move to the target vault's store.
   */
  rename(fromVaultId: string, fromRel: string, toVaultId: string, toRel: string): Promise<void> {
    const move = (): Promise<void> => this.renameNow({ fromVaultId, fromRel, toVaultId, toRel });
    const sameVault = fromVaultId === toVaultId;
    return this.run(() => this.locked(fromVaultId, () => (sameVault ? move() : this.locked(toVaultId, move))), undefined);
  }

  /** Drops expired versions everywhere -- run once at startup. */
  sweep(): Promise<void> {
    return this.run(async () => {
      const vaults = await fsp.readdir(this.options.root, { withFileTypes: true }).catch(() => []);
      for (const vault of vaults.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))) {
        await this.locked(vault.name, () => this.sweepVault(vault.name));
      }
    }, undefined);
  }

  private async captureNow(note: CapturedText, limits: NoteHistoryLimits, options: CaptureOptions): Promise<boolean> {
    const { vaultId, relPath, content, origin, run } = note;
    const index = await this.readIndex(vaultId, { forWriting: true });
    let key = findKey(index, relPath);
    if (key === null) {
      key = relPath;
      index[key] = crypto.randomBytes(8).toString('hex');
      await this.writeIndex(vaultId, index);
    }
    const dir = this.dirOf(vaultId, index[key]);
    const entries = await readEntries(dir, { forWriting: true });
    const newest = entries[entries.length - 1];
    const at = this.now();
    if (newest !== undefined) {
      if (options.throttled === true && at - newest.at < THROTTLE_MS) {
        return false;
      }
      // req-215: the same run wrote last, so the text before its first write is already kept.
      if (run !== undefined && newest.run === run && newest.origin === origin) {
        return false;
      }
      // An open tab gives its text with LF only: the text a writer just kept with CRLF is the same version.
      const kept = await fsp.readFile(path.join(dir, `${newest.id}.md`), 'utf-8').catch(() => null);
      if (kept !== null && toLf(kept) === toLf(content)) {
        return false;
      }
    }
    const entry: NoteHistoryEntry = { id: `${at.toString(36)}-${crypto.randomBytes(3).toString('hex')}`, at, origin, bytes: Buffer.byteLength(content, 'utf-8'), ...(run === undefined ? {} : { run }) };
    await fsp.mkdir(dir, { recursive: true });
    await this.options.replace(path.join(dir, `${entry.id}.md`), content);
    await this.writeEntries(dir, await prune(dir, [...entries, entry], limits, this.now()));
    return true;
  }

  private async renameNow(move: HistoryMove): Promise<void> {
    const { fromVaultId, fromRel, toVaultId, toRel } = move;
    const source = await this.readIndex(fromVaultId, { forWriting: true });
    const sameVault = fromVaultId === toVaultId;
    const target = sameVault ? source : await this.readIndex(toVaultId, { forWriting: true });
    const from = fromRel.toLowerCase();
    let changed = false;
    for (const key of Object.keys(source).filter((k) => k.toLowerCase() === from || k.toLowerCase().startsWith(`${from}/`))) {
      const id = source[key];
      const next = toRel + key.slice(fromRel.length);
      if (!sameVault && !(await this.moveFolder(id, fromVaultId, toVaultId))) {
        continue; // Held by another program: the versions stay listed where they are.
      }
      delete source[key];
      changed = true;
      const occupied = findKey(target, next);
      if (occupied !== null) {
        // The target path already had a history (an earlier file of that name): both lists are kept, merged (req-215).
        await mergeVersions(this.dirOf(toVaultId, target[occupied]), this.dirOf(toVaultId, id), this.options.replace);
        delete target[occupied];
      }
      target[next] = id;
    }
    if (changed) {
      await this.writeIndex(fromVaultId, source);
      if (!sameVault) {
        await this.writeIndex(toVaultId, target);
      }
    }
  }

  private async moveFolder(id: string, fromVaultId: string, toVaultId: string): Promise<boolean> {
    await fsp.mkdir(path.join(this.options.root, toVaultId), { recursive: true });
    return fsp.rename(this.dirOf(fromVaultId, id), this.dirOf(toVaultId, id)).then(() => true, (error: NodeJS.ErrnoException) => error.code === 'ENOENT');
  }

  private async sweepVault(vaultId: string): Promise<void> {
    const limits = this.options.limits();
    const index = await this.readIndex(vaultId, { forWriting: true });
    let changed = !(await hasLastIndex(path.join(this.options.root, vaultId)));
    for (const key of Object.keys(index)) {
      const dir = this.dirOf(vaultId, index[key]);
      const entries = await readEntries(dir, { forWriting: true }).catch(() => null);
      if (entries === null) {
        continue; // Its list cannot be read now: nothing of it expires today.
      }
      const kept = await prune(dir, entries, limits, this.now());
      if (kept.length === 0) {
        await fsp.rm(dir, { recursive: true, force: true });
        delete index[key];
        changed = true;
      } else if (kept.length !== entries.length) {
        await this.writeEntries(dir, kept);
      }
    }
    if (changed) {
      await this.writeIndex(vaultId, index);
    }
  }

  /** `task` under the vault's cross-process lock (no locks: this process is the only writer). */
  private locked<T>(vaultId: string, task: () => Promise<T>): Promise<T> {
    return this.options.locks?.forName(`history:${vaultId}`, task) ?? task();
  }

  private run<T>(task: () => Promise<T>, fallback: T): Promise<T> {
    const next = this.queue.then(task).catch((error: unknown) => {
      console.warn('[history]', error);
      return fallback;
    });
    this.queue = next;
    return next;
  }

  private runRequired<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private dirOf(vaultId: string, id: string): string {
    return path.join(this.options.root, vaultId, id);
  }

  private readIndex(vaultId: string, options?: ReadForWriting): Promise<VaultIndex> {
    return readIndexFile(path.join(this.options.root, vaultId), options);
  }

  private writeIndex(vaultId: string, index: VaultIndex): Promise<void> {
    return writeIndexFile(path.join(this.options.root, vaultId), index, this.options.replace);
  }

  private async writeEntries(dir: string, entries: NoteHistoryEntry[]): Promise<void> {
    await this.options.replace(path.join(dir, 'entries.json'), JSON.stringify(entries));
  }
}
