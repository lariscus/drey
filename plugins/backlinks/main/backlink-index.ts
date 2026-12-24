/**
 * The per-vault outlink index (milestone 54): every `.md` file's parsed
 * `[[wikilink]]` occurrences, kept fresh through the save-hook and
 * vault-change registries (the tag-index shape: a coalesced, shared
 * round per rebuild that reads only changed notes (D-161), an
 * incremental re-index per save/write, a drop per delete).
 * Resolution to backlink rows happens at QUERY time against a note index
 * built from the current file list — a rename or new file reshapes
 * resolution without re-reading every note's links.
 */
import { extractLinkTargets } from '../shared/link-targets';
import type { LinkOccurrence } from '../shared/link-targets';
import { buildNoteIndex, type NoteIndex, type VaultNoteIndex } from '../../../shared/wikilinks';
import { collectBacklinks, collectFallbackBacklinks } from '../shared/link-index';
import type { FallbackSource } from '../shared/link-index';
import type { BacklinkRow } from '../shared/link-index';
import type { NoteSweepRequest } from '../../../shared/plugin-api';
import { ShownIndexes } from '../../../shared/shown-indexes';
import { SweptNoteIndex, type IndexState } from '../../../shared/swept-note-index';
import { isListedNote } from '../../../shared/note-listing';

/** One vault's outlinks: the file list plus each file's occurrences, kept by a shared round (D-161). */
class VaultLinks {
  /** Every note's occurrences; a rebuild re-reads only notes that changed (`SweptNoteIndex`). */
  private readonly notes: SweptNoteIndex<LinkOccurrence[]>;

  constructor(vaultId: string, sweep: (request: NoteSweepRequest) => Promise<readonly string[]>) {
    this.notes = new SweptNoteIndex({
      vaultId,
      sweep,
      parse: (_path, content) => extractLinkTargets(content),
      // A save or a write may name any file (a draft): the listing's own rule.
      includes: isListedNote,
    });
  }

  /** Requests a rebuild, coalesced; resolves when a round covering it has run. */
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

  /** Re-indexes one file after a save; a first sighting joins the file list. */
  reindexFile(path: string, content: string): void {
    this.notes.reindexFile(path, content);
  }

  /** Drops a file after it is deleted. */
  removeFile(path: string): void {
    this.notes.removeFile(path);
  }

  private get paths(): readonly string[] {
    return this.notes.paths();
  }

  private get links(): ReadonlyMap<string, readonly LinkOccurrence[]> {
    return this.notes.records();
  }

  /** This vault's note index and outlinks, for the cross-vault fallback pass. */
  snapshot(): { index: NoteIndex; outlinks: ReadonlyMap<string, readonly LinkOccurrence[]> } {
    return { index: buildNoteIndex(this.paths), outlinks: this.links };
  }

  /** The backlink rows for one note, resolved against the current file list. */
  backlinksFor(path: string): BacklinkRow[] {
    const index: NoteIndex = buildNoteIndex(this.paths);
    if (!index.all.includes(path)) {
      return [];
    }
    return collectBacklinks(path, this.links, index);
  }
}

/** One index per vault of the open workspace, keyed by vault id (ADR-0051). */
export class BacklinkIndex extends ShownIndexes<VaultLinks> {
  constructor(sweep: (request: NoteSweepRequest) => Promise<readonly string[]>) {
    super((vaultId) => new VaultLinks(vaultId, sweep));
  }

  /** Re-indexes one file after a save. */
  reindexFile(vaultId: string, path: string, content: string): void {
    this.forNote(vaultId)?.reindexFile(path, content);
  }

  /** Drops a file's links after it is deleted. */
  removeFile(vaultId: string, path: string): void {
    this.get(vaultId)?.removeFile(path);
  }

  /**
   * The backlink rows for one note in one vault (empty when unknown). With
   * `fallback`, links of other vaults that reached this note through the
   * link fallback (E13-4) are added: `order` is the fallback search order
   * (active vault first, then the registry order), `reach` the other vaults
   * a vault's links look through (`linkReach`).
   */
  backlinksFor(
    vaultId: string,
    path: string,
    fallback?: { order: readonly string[]; reach: (vaultId: string) => readonly string[] },
  ): BacklinkRow[] {
    const own = this.get(vaultId)?.backlinksFor(path) ?? [];
    const from = fallback?.order.filter((id) => id !== vaultId && fallback.reach(id).includes(vaultId)) ?? [];
    if (fallback === undefined || from.length === 0) {
      return own;
    }
    const vaults: VaultNoteIndex[] = [];
    const sources: FallbackSource[] = [];
    for (const id of fallback.order) {
      const snap = this.get(id)?.snapshot();
      if (snap === undefined) {
        continue;
      }
      vaults.push({ vaultId: id, index: snap.index });
      if (from.includes(id)) {
        sources.push({ vaultId: id, outlinks: snap.outlinks });
      }
    }
    if (!vaults.some((v) => v.vaultId === vaultId && v.index.all.includes(path))) {
      return own;
    }
    const looked = (source: string): VaultNoteIndex[] => vaults.filter((v) => v.vaultId === source || fallback.reach(source).includes(v.vaultId));
    const others = sources.sort((a, b) => a.vaultId.localeCompare(b.vaultId));
    return [...own, ...others.flatMap((source) => collectFallbackBacklinks({ vaultId, path }, [source], looked(source.vaultId)))];
  }
}
