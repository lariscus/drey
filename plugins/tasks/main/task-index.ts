/**
 * The task indexes, plugin-side (ADR-0033, converted in ADR-0044,
 * per-vault since milestone 34 — the last piece of the M-B follow-up): one
 * {@link VaultTaskIndex} per registered vault, each a per-file cache of
 * every checkbox / `#task` line, derived purely by `shared/tasks`. Backs
 * the renderer panel's vault / all-vaults scopes (document scope is scanned
 * live from the open buffer).
 *
 * Same lifecycle and exclusion rules as the Tags plugin's index: the
 * literal `templates/` folder is always skipped, and so is the
 * user-configured templates folder when that differs; everything else,
 * `daily/` included, is scanned. A rebuild per vault on vault open /
 * refresh reads only the notes that changed, in a round shared with the
 * other indexes (`ctx.vault.sweepNotes`, D-161), one file re-indexed on `note:save` (a save hook) and on a raw
 * vault write, dropped on delete — there is no file watcher (ADR-0018).
 * Both kinds of task are kept; the list filters, so a changed filter needs no rebuild.
 */
import type { NoteSweepRequest } from '../../../shared/plugin-api';
import { ShownIndexes } from '../../../shared/shown-indexes';
import { SweptNoteIndex, type IndexState } from '../../../shared/swept-note-index';
import { isListedNote } from '../../../shared/note-listing';
import { inTemplateFolder } from '../../../shared/template-folders';
import { scanTasks, TaskRecord } from '../shared/tasks';

/** One vault's index: files → their task records, kept by a shared round (D-161). */
class VaultTaskIndex {
  /** The per-note records; a rebuild re-reads only notes that changed (`SweptNoteIndex`). */
  private readonly notes: SweptNoteIndex<TaskRecord[]>;

  constructor(
    vaultId: string,
    sweep: (request: NoteSweepRequest) => Promise<readonly string[]>,
    private readonly getTemplatesDir?: () => string | readonly string[],
  ) {
    this.notes = new SweptNoteIndex({
      vaultId,
      sweep,
      parse: (path, content) => scanTasks(path, content, vaultId),
      includes: (path) => !this.isExcluded(path),
    });
  }

  /**
   * The templates and prompts folders hold patterns to insert, not work to do. A save or a write may name
   * any file, so the listing's own rule is asked here too.
   */
  private isExcluded(path: string): boolean {
    return !isListedNote(path) || inTemplateFolder(path, this.getTemplatesDir?.() ?? '');
  }

  /** Requests a rebuild, coalesced; a round reads only the notes that changed since the last. */
  requestRebuild(options: { force?: boolean } = {}): Promise<void> {
    return this.notes.requestRebuild(options);
  }

  get state(): IndexState {
    return this.notes.state;
  }

  ready(): Promise<boolean> {
    return this.notes.ready();
  }

  get unread(): readonly string[] {
    return this.notes.unread;
  }

  markUnread(path: string): void {
    this.notes.markUnread(path);
  }

  get ignoresSome(): boolean {
    return this.notes.ignoresSome;
  }

  isIgnored(path: string): boolean {
    return this.notes.isIgnored(path);
  }

  close(): void {
    this.notes.close();
  }

  /** Re-indexes one file after a save (or drops it if it now sits under an excluded folder). */
  reindexFile(path: string, content: string): void {
    this.notes.reindexFile(path, content);
  }

  /** Drops a file's records after it is deleted. */
  removeFile(path: string): void {
    this.notes.removeFile(path);
  }

  /** Every task line in the vault, file order then document order. */
  all(): TaskRecord[] {
    const out: TaskRecord[] = [];
    for (const records of this.notes.records().values()) {
      for (const record of records) {
        out.push(record);
      }
    }
    return out;
  }
}

/** One index per vault of the open workspace, keyed by vault id (ADR-0051). */
export class TaskIndex extends ShownIndexes<VaultTaskIndex> {
  /**
   * @param sweep `ctx.vault.sweepNotes` (SDK 1.135): the shared round
   *   that hands each changed note's text to the index.
   * @param getTemplatesDir the configured templates folder (vault-relative,
   *   no slashes) -- its files are excluded too. Optional; the literal
   *   `templates/` is always excluded regardless.
   */
  constructor(
    sweep: (request: NoteSweepRequest) => Promise<readonly string[]>,
    getTemplatesDir?: () => string | readonly string[],
  ) {
    super((vaultId) => new VaultTaskIndex(vaultId, sweep, getTemplatesDir));
  }

  /** Re-indexes one file after a save (or drops it if it now sits under an excluded folder). */
  reindexFile(vaultId: string, path: string, content: string): void {
    this.forNote(vaultId)?.reindexFile(path, content);
  }

  /** Drops a file's records after it is deleted. */
  removeFile(vaultId: string, path: string): void {
    this.get(vaultId)?.removeFile(path);
  }

  /** Every task line in every known vault, each stamped with its `vaultId`. */
  all(): TaskRecord[] {
    const out: TaskRecord[] = [];
    for (const index of this.indexes()) {
      // A loop, not a spread: `push(...list)` passes every element as an
      // argument and throws above the engine's argument limit (D-165).
      for (const record of index.all()) {
        out.push(record);
      }
    }
    return out;
  }
}
