import { toLf } from './line-endings';
import type { NoteListingGaps, NoteStamp, NoteSweepRequest, UnreadPlace } from './plugin-api';

/**
 * Whether a vault's first round is through. Until it is, an index holds nothing
 * or a part; `failed`: the vault could not be listed.
 */
export type IndexState = 'building' | 'ready' | 'failed';

/** Waits for the first round of each vault; the ids of those that could not be indexed. */
export async function unindexedVaults(
  vaultIds: readonly string[],
  ready: (vaultId: string) => Promise<boolean>,
): Promise<string[]> {
  const read = await Promise.all(vaultIds.map((id) => ready(id)));
  return vaultIds.filter((_, at) => !read[at]);
}

/** What a model's answer says of a vault whose notes could not be indexed. */
export function unindexedNote(vault: string): string {
  return `[vault "${vault}" could not be indexed: its notes are missing from this answer]`;
}

/** What a model's answer says of folders and notes that could not be read; it names none of them. */
export function unreadNote(vault: string, count: number): string {
  return `[vault "${vault}": ${count} ${count === 1 ? 'folder or note' : 'folders or notes'} could not be read, so this answer may miss what is there]`;
}

/** The vaults' unread folders and notes, as a provider names them. A vault that was never read is told by `whenIndexed` instead. */
export function unreadPlacesOf(vaultIds: readonly string[], index: { state(vaultId: string): IndexState; unread(vaultId: string): readonly string[] }): UnreadPlace[] {
  return vaultIds.filter((id) => index.state(id) === 'ready').flatMap((vaultId) => index.unread(vaultId).map((path) => ({ vaultId, path })));
}

/** How a {@link SweptNoteIndex} reads and keeps its notes. */
export interface SweptNoteIndexOptions<R> {
  readonly vaultId: string;
  /** `ctx.vault.sweepNotes` (SDK 1.135). */
  readonly sweep: (request: NoteSweepRequest) => Promise<readonly string[]>;
  /** The plugin's own record for one note, from its text with LF line ends. */
  readonly parse: (path: string, content: string) => R;
  /** Whether a path belongs in the index (e.g. not under the templates folder). */
  readonly includes: (path: string) => boolean;
}

const sameStamp = (a: NoteStamp | undefined, b: NoteStamp): boolean =>
  a !== undefined && a.mtimeMs === b.mtimeMs && a.size === b.size;

/** Whether `path` or a folder above it is one of `places`. */
function isIn(path: string, places: ReadonlySet<string>): boolean {
  for (let at = path; ; at = at.slice(0, at.lastIndexOf('/'))) {
    if (places.has(at)) {
      return true;
    }
    if (!at.includes('/')) {
      return false;
    }
  }
}

const NO_GAPS: NoteListingGaps = { unread: [], ignoresSome: false, isIgnored: () => false };

/**
 * One vault's per-note records, kept by a plugin's index (D-161): the
 * bookkeeping the tags, tasks and backlinks indexes share, the records
 * and their parser stay the plugin's. A rebuild is one shared round
 * (`sweepNotes`) that re-reads only the notes whose size or modification
 * time changed since the round that read them; unchanged notes keep their
 * records. The map a reader sees is always complete and in path order: a
 * rebuild builds a new map and swaps it in at the end. Rebuild requests
 * coalesce (a burst collapses into at most one extra round); a save or a
 * delete that lands during a round beats the round's older read.
 */
export class SweptNoteIndex<R> {
  private byPath = new Map<string, R>();
  private stamps = new Map<string, NoteStamp>();
  /** When a note was reindexed whose stamp is not known yet. */
  private readonly reindexedAt = new Map<string, number>();
  private listed: string[] = [];
  /** Paths reindexed or removed while a round runs: its reads of them are stale. */
  private touchedInRound: Set<string> | null = null;
  /** Records set by `reindexFile` while a round runs; they join the round's map. */
  private reindexedInRound: Map<string, R> | null = null;
  private rebuildChain: Promise<void> = Promise.resolve();
  private rebuildRequested = false;
  private forceRequested = false;
  /** A round was asked for; one went through; the last one could not list the vault. */
  private asked = false;
  private read = false;
  private unlistable = false;
  private gaps = NO_GAPS;
  /** Notes that changed and could not be read since; the second set holds those of the running round. */
  private notReread = new Set<string>();
  private notRereadInRound = new Set<string>();
  private closed = false;

  constructor(private readonly options: SweptNoteIndexOptions<R>) {}

  get state(): IndexState {
    if (this.read) {
      return 'ready';
    }
    return this.unlistable ? 'failed' : 'building';
  }

  /**
   * The folders and notes the last round could not read; `''` when it could not list the vault at all. What an
   * earlier round read of them is still in the index. With them the notes that could not be read again after a change.
   */
  get unread(): readonly string[] {
    return this.unlistable ? [''] : [...new Set([...this.gaps.unread, ...this.notReread])];
  }

  /** Whether the last round left notes or folders out because git ignores them. */
  get ignoresSome(): boolean {
    return this.gaps.ignoresSome;
  }

  /** Whether git ignores the note, as the last round saw it: what the index leaves out of a saved note too. */
  isIgnored(path: string): boolean {
    return this.gaps.isIgnored(path);
  }

  /** The index is dropped: a round that still runs reads nothing more for it. */
  close(): void {
    this.closed = true;
  }

  /**
   * Resolves once the first round is through: false when the vault could not be
   * listed. Starts a round when none was asked for or the last one failed.
   */
  async ready(): Promise<boolean> {
    if (!this.read) {
      await (this.asked && !this.unlistable ? this.rebuildChain : this.requestRebuild());
    }
    return this.read;
  }

  /**
   * Requests a rebuild, coalesced; resolves when a round covering it has
   * run. `force` (the owner's manual refresh) reads every note on that
   * round, whatever its stamp says.
   */
  requestRebuild(options: { force?: boolean } = {}): Promise<void> {
    this.asked = true;
    this.rebuildRequested = true;
    this.forceRequested ||= options.force === true;
    const run = this.rebuildChain.then(async () => {
      while (this.rebuildRequested) {
        this.rebuildRequested = false;
        const force = this.forceRequested;
        this.forceRequested = false;
        await this.rebuild(force);
      }
    });
    this.rebuildChain = run.catch(() => undefined);
    return run;
  }

  private async rebuild(force: boolean): Promise<void> {
    const { vaultId, sweep, parse, includes } = this.options;
    const taken = new Map<string, { record: R; stamp: NoteStamp }>();
    const touched = new Set<string>();
    const reindexed = new Map<string, R>();
    this.touchedInRound = touched;
    this.reindexedInRound = reindexed;
    this.notRereadInRound = new Set();
    let gaps = NO_GAPS;
    let listing: readonly string[];
    try {
      listing = await sweep({
        vaultId,
        gaps: (found) => (gaps = found),
        wants: (path, stamp) =>
          !this.closed &&
          includes(path) &&
          !touched.has(path) &&
          (force || !this.byPath.has(path) || !sameStamp(this.stamps.get(path), stamp)),
        take: (note) => {
          if (!touched.has(note.path)) {
            this.notRereadInRound.delete(note.path);
            taken.set(note.path, { record: parse(note.path, toLf(note.content)), stamp: note.stamp });
          }
        },
      });
    } catch {
      this.unlistable = true;
      return; // Unlistable vault: the index stays as it was.
    } finally {
      this.touchedInRound = null;
      this.reindexedInRound = null;
    }
    listing = this.withUnread(listing, gaps.unread);
    const next = new Map<string, R>();
    const nextStamps = new Map<string, NoteStamp>();
    // A note removed while the round ran is gone, whatever the round read of
    // it before (it was listed and maybe taken before the delete landed).
    const removed = (path: string): boolean => touched.has(path) && !reindexed.has(path);
    for (const path of listing) {
      if (removed(path)) {
        continue;
      }
      const fresh = reindexed.get(path) ?? taken.get(path)?.record;
      if (fresh !== undefined) {
        next.set(path, fresh);
        const stamp = taken.get(path)?.stamp;
        if (stamp !== undefined && !reindexed.has(path)) {
          nextStamps.set(path, stamp);
        }
        continue;
      }
      if (touched.has(path) || !includes(path)) {
        continue;
      }
      // Unchanged, or changed but unreadable now: the last record stays
      // (with its old stamp, so the next round tries again).
      const old = this.byPath.get(path);
      if (old !== undefined) {
        next.set(path, old);
        const stamp = this.stamps.get(path);
        if (stamp !== undefined) {
          nextStamps.set(path, stamp);
        }
      }
    }
    const listedNow = listing.filter((path) => !removed(path));
    for (const [path, record] of reindexed) {
      if (!next.has(path) && !gaps.isIgnored(path)) {
        next.set(path, record);
        listedNow.push(path);
      }
    }
    this.read = true;
    this.unlistable = false;
    this.gaps = gaps;
    this.notReread = this.notRereadInRound;
    this.byPath = next;
    this.stamps = nextStamps;
    this.listed = listedNow;
  }

  /** The listing with the known notes of folders it could not look into: they are not gone. */
  private withUnread(listing: readonly string[], unread: readonly string[]): readonly string[] {
    if (unread.length === 0) {
      return listing;
    }
    const listed = new Set(listing);
    const places = new Set(unread);
    const kept = this.listed.filter((path) => !listed.has(path) && isIn(path, places));
    return kept.length === 0 ? listing : [...listing, ...kept].sort((a, b) => a.localeCompare(b));
  }

  /** Re-indexes one note from its text (a save, a write); drops it when it is out of scope. */
  reindexFile(path: string, content: string): void {
    if (!this.options.includes(path) || this.gaps.isIgnored(path)) {
      this.removeFile(path);
      return;
    }
    const record = this.options.parse(path, toLf(content));
    this.touchedInRound?.add(path);
    this.reindexedInRound?.set(path, record);
    this.settle(path);
    this.byPath.set(path, record);
    // The stamp of this text is not known: the next round reads it once.
    this.stamps.delete(path);
    this.reindexedAt.set(path, Date.now());
    if (!this.listed.includes(path)) {
      this.listed = [...this.listed, path];
    }
  }

  /** Drops a deleted note. */
  removeFile(path: string): void {
    this.touchedInRound?.add(path);
    this.reindexedInRound?.delete(path);
    this.settle(path);
    this.byPath.delete(path);
    this.stamps.delete(path);
    this.reindexedAt.delete(path);
    this.listed = this.listed.filter((p) => p !== path);
  }

  /** The note changed and could not be read: it keeps what is known of it, counts as unread, and the next round reads it. */
  markUnread(path: string): void {
    if (this.options.includes(path) && !this.gaps.isIgnored(path)) {
      this.notReread.add(path);
      this.notRereadInRound.add(path);
      this.stamps.delete(path);
    }
  }

  /** A note that was read or deleted since the round is no gap any more. */
  private settle(path: string): void {
    this.notReread.delete(path);
    this.notRereadInRound.delete(path);
    if (this.gaps.unread.includes(path)) {
      this.gaps = { ...this.gaps, unread: this.gaps.unread.filter((place) => place !== path) };
    }
  }

  /** When the note was last changed, as far as the index knows; null for a note it does not hold. */
  modifiedMs(path: string): number | null {
    return this.stamps.get(path)?.mtimeMs ?? this.reindexedAt.get(path) ?? null;
  }

  /** The records per note, in path order. */
  records(): ReadonlyMap<string, R> {
    return this.byPath;
  }

  /** Every `.md` path of the last round plus the notes reindexed since. */
  paths(): readonly string[] {
    return this.listed;
  }
}
