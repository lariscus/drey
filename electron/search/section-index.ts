/**
 * The section indexes (ADR-0017). One {@link VaultIndex} per registered
 * vault, each deriving two things purely from the note bodies it scans:
 *
 *  - a **vocabulary** (`tag` + how many sections carry it) for `#tag`
 *    autocomplete and the search panel's tag picker;
 *  - the **sections** themselves (`SectionRecord[]`) — every
 *    heading-delimited section, tagged or not, so free-text search covers
 *    untagged notes too (milestone 33; tag-only queries still require the
 *    tags, so untagged sections only surface for text queries).
 *
 * The literal `templates/` folder is always skipped, and so is the
 * user-configured templates folder when that differs; everything else,
 * `daily/` included, is scanned. A rebuild per vault on vault open /
 * refresh / vault-change events reads only the notes that changed, in a
 * round shared with the other indexes (`ctx.vault.sweepNotes`, D-161); a
 * single file is re-indexed on `note:save` (a save hook) and dropped on
 * delete.
 */
import { foldedHayOf, sectionRecordsFor, type SearchableSection } from '../../shared/section-search';
import type { NoteSweepRequest, SectionSearchScope, TagEntry } from '../../shared/plugin-api';
import { ShownIndexes } from '../../shared/shown-indexes';
import { SweptNoteIndex, type IndexState } from '../../shared/swept-note-index';
import { isListedNote } from '../../shared/note-listing';
import { inTemplateFolder } from '../../shared/template-folders';

/** `{ tag, count }` for the vocabulary — the SDK's `TagEntry` shape. */
export type { TagEntry };

/** One section of a note as the index keeps it: with its folded text, so that a query folds only itself. */
export type SectionRecord = SearchableSection & { readonly foldedHay: string };

/** One vault's index: files → their section records, kept by a shared round (D-161). */
class VaultIndex {
  /** The per-note records; a rebuild re-reads only notes that changed (`SweptNoteIndex`). */
  private readonly notes: SweptNoteIndex<SectionRecord[]>;

  constructor(
    vaultId: string,
    sweep: (request: NoteSweepRequest) => Promise<readonly string[]>,
    private readonly getTemplatesDir?: () => string | readonly string[],
  ) {
    this.notes = new SweptNoteIndex({
      vaultId,
      sweep,
      parse: recordsFor,
      includes: (path) => !this.isExcluded(path),
    });
  }

  /** A save or a write may name any file, so the listing's own rule is asked here too. */
  private isExcluded(path: string): boolean {
    return !isListedNote(path) || inTemplateFolder(path, this.getTemplatesDir?.() ?? '');
  }

  /**
   * Requests a rebuild, coalesced: bursts collapse into at most one extra
   * round, and a round reads only the notes that changed since the last.
   * Resolves when a round covering this request has run.
   */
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

  /** Whether a note belongs in the index: no template, and nothing git ignores. */
  takes(path: string): boolean {
    return !this.isExcluded(path) && !this.isIgnored(path);
  }

  modifiedMs(path: string): number | null {
    return this.notes.modifiedMs(path);
  }

  /** The records per file, as a reader sees them now (D-163's pages iterate files in path order). */
  files(): ReadonlyMap<string, readonly SectionRecord[]> {
    return this.notes.records();
  }

  getVocabulary(counts: Map<string, number>): void {
    for (const records of this.notes.records().values()) {
      for (const record of records) {
        for (const tag of record.tags) {
          counts.set(tag, (counts.get(tag) ?? 0) + 1);
        }
      }
    }
  }
}

/** One index per vault of the open workspace, keyed by vault id (ADR-0051). */
export class SectionIndex extends ShownIndexes<VaultIndex> {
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
    super((vaultId) => new VaultIndex(vaultId, sweep, getTemplatesDir));
  }

  /** Re-indexes one file after a save (or drops it if it now sits under an excluded folder). */
  reindexFile(vaultId: string, path: string, content: string): void {
    this.forNote(vaultId)?.reindexFile(path, content);
  }

  /** Drops a file's records after it is deleted. */
  removeFile(vaultId: string, path: string): void {
    this.get(vaultId)?.removeFile(path);
  }

  /** Whether a note of an open vault belongs in the index, as one that is only in a tab so far. */
  takes(vaultId: string, path: string): boolean {
    return this.get(vaultId)?.takes(path) === true;
  }

  /** When the note was last changed, null for one the index does not hold. */
  modifiedMs(vaultId: string, path: string): number | null {
    return this.get(vaultId)?.modifiedMs(path) ?? null;
  }

  /** `{ tag, count }` for every known tag across ALL vaults, most-used first, then alphabetical. */
  getVocabulary(): TagEntry[] {
    const counts = new Map<string, number>();
    for (const index of this.indexes()) {
      index.getVocabulary(counts);
    }
    return sortedVocabulary(counts);
  }

  /**
   * `{ tag, count }` for ONE vault's tags (milestone 53 — the rename /
   * merge UI's per-vault list), same ordering. A vault without an index
   * (not yet built) contributes nothing.
   */
  vocabularyFor(vaultId: string): TagEntry[] {
    const counts = new Map<string, number>();
    this.get(vaultId)?.getVocabulary(counts);
    return sortedVocabulary(counts);
  }

  /** The tags of one vault note by note, notes without one left out; empty while the vault has no index. */
  tagsByNote(vaultId: string): ReadonlyMap<string, readonly string[]> {
    const notes = new Map<string, readonly string[]>();
    for (const [path, records] of this.get(vaultId)?.files() ?? []) {
      const tags = new Set(records.flatMap((record) => record.tags));
      if (tags.size > 0) {
        notes.set(path, [...tags]);
      }
    }
    return notes;
  }

  /**
   * The records per file of each vault a scope names: no scope is the active vault, `all` every vault of the workspace.
   */
  filesInScope(
    scope: SectionSearchScope | undefined,
    activeVaultId: string | null,
  ): { vaultId: string; files: ReadonlyMap<string, readonly SectionRecord[]> }[] {
    return this.scopeVaultIds(scope, activeVaultId).flatMap((vaultId) => {
      const index = this.get(vaultId);
      return index !== undefined ? [{ vaultId, files: index.files() }] : [];
    });
  }

  private scopeVaultIds(scope: SectionSearchScope | undefined, activeVaultId: string | null): string[] {
    if (scope === undefined) {
      return activeVaultId !== null && this.get(activeVaultId) !== undefined ? [activeVaultId] : [];
    }
    if (scope.kind === 'vault') {
      return this.get(scope.vaultId) !== undefined ? [scope.vaultId] : [];
    }
    return scope.kind === 'vaults' ? this.ids().filter((id) => scope.vaultIds.includes(id)) : this.ids();
  }
}

function recordsFor(path: string, content: string): SectionRecord[] {
  return sectionRecordsFor(path, content).map((record) => ({ ...record, foldedHay: record.foldedHay ?? foldedHayOf(record) }));
}

function sortedVocabulary(counts: ReadonlyMap<string, number>): TagEntry[] {
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
