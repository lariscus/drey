import { isGone } from './vault-listing';
import type { NoteListingGaps, NoteStamp, NoteSweepRequest } from '../shared/plugin-api';

/** What the sweeper needs of the vault manager. */
export interface NoteSweepSource {
  searchableStats(vaultId: string): Promise<NoteListingGaps & { readonly notes: ReadonlyArray<{ path: string; mtimeMs: number; size: number }> }>;
  readNoteText(path: string, vaultId: string): Promise<string>;
}

interface Participant {
  readonly request: NoteSweepRequest;
  readonly resolve: (paths: readonly string[]) => void;
  readonly reject: (error: unknown) => void;
}

/** One vault's rounds: the one running and the one gathering its plugins. */
interface VaultRounds {
  running: Promise<void> | null;
  pending: Participant[] | null;
}

/**
 * The shared index round behind `ctx.vault.sweepNotes` (SDK 1.135, D-161).
 * Every plugin that asks for a round of the same vault before the next
 * macrotask joins one round: one listing with stamps, then each note read
 * once — one read at a time — for every plugin whose `wants` asked for it.
 * A request that lands while a round runs gathers the next round, which
 * starts when the running one ends; rounds of one vault never overlap.
 */
export class NoteSweeper {
  private readonly vaults = new Map<string, VaultRounds>();

  constructor(
    private readonly source: NoteSweepSource,
    private readonly log: (message: string) => void = () => undefined,
  ) {}

  sweep(request: NoteSweepRequest): Promise<readonly string[]> {
    return new Promise<readonly string[]>((resolve, reject) => {
      const rounds = this.roundsOf(request.vaultId);
      const participant: Participant = { request, resolve, reject };
      if (rounds.pending !== null) {
        rounds.pending.push(participant);
        return;
      }
      const gathered: Participant[] = [participant];
      rounds.pending = gathered;
      const before = rounds.running ?? Promise.resolve();
      rounds.running = before
        .then(() => new Promise<void>((done) => setImmediate(done)))
        .then(() => {
          rounds.pending = null;
          return this.run(request.vaultId, gathered);
        })
        .finally(() => {
          if (rounds.pending === null && this.vaults.get(request.vaultId) === rounds) {
            rounds.running = null;
          }
        });
    });
  }

  private roundsOf(vaultId: string): VaultRounds {
    let rounds = this.vaults.get(vaultId);
    if (rounds === undefined) {
      rounds = { running: null, pending: null };
      this.vaults.set(vaultId, rounds);
    }
    return rounds;
  }

  private async run(vaultId: string, participants: readonly Participant[]): Promise<void> {
    let listing: Awaited<ReturnType<NoteSweepSource['searchableStats']>>;
    try {
      listing = await this.source.searchableStats(vaultId);
    } catch (error) {
      for (const p of participants) {
        p.reject(error);
      }
      return;
    }
    const unread = [...listing.unread];
    for (const entry of listing.notes) {
      const stamp: NoteStamp = { mtimeMs: entry.mtimeMs, size: entry.size };
      const takers = participants.filter((p) => this.guard(() => p.request.wants(entry.path, stamp), false));
      if (takers.length === 0) {
        continue;
      }
      let content: string;
      try {
        content = await this.source.readNoteText(entry.path, vaultId);
      } catch (error) {
        if (!isGone(error)) {
          unread.push(entry.path);
        }
        continue; // Listed, never taken.
      }
      for (const p of takers) {
        this.guard(() => p.request.take({ path: entry.path, content, stamp }), undefined);
      }
    }
    const paths = listing.notes.map((entry) => entry.path);
    const gaps: NoteListingGaps = { unread, ignoresSome: listing.ignoresSome, isIgnored: listing.isIgnored };
    for (const p of participants) {
      this.guard(() => p.request.gaps?.(gaps), undefined);
      p.resolve(paths);
    }
  }

  private guard<T>(fn: () => T, fallback: T): T {
    try {
      return fn();
    } catch (error) {
      this.log(`note sweep: a plugin callback failed: ${error instanceof Error ? error.message : String(error)}`);
      return fallback;
    }
  }
}
