/**
 * What the catch-up needs of the store (req-541): the stamp of the newest record taken, the
 * keys already taken, and one write that records new facts and moves the stamp together. The host writes
 * pending facts into the daily note and marks them written, so a fact is neither lost nor written twice.
 */
import type { JournalFact } from '../core/memory-store';

export interface JournalLedger {
  stamp(): Promise<string | null>;
  knownKeys(): Promise<ReadonlySet<string>>;
  /** Records the facts (as not yet written) and the new stamp in one write; returns the facts it added. */
  record(facts: readonly JournalFact[], stamp: string | null): Promise<readonly JournalFact[]>;
  /** Facts not yet in the daily note, oldest first. */
  pendingFacts(): Promise<readonly JournalFact[]>;
  /** The host put these into the daily note. */
  markWritten(keys: readonly string[]): Promise<void>;
}
