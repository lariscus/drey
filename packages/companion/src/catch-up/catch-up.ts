/**
 * The catch-up at start (req-541): the engine records since Pia's last stamp become journal
 * facts, one sentence each with its source, and what the day's conversation opens with. A record is taken
 * once: by its key, and by the stamp that moves past it in the same write. A second start with nothing new
 * adds nothing and opens with no recap. Nothing here runs on its own: the host calls it when Drey starts.
 */
import type { JournalFact, MemoryCard } from '../core/memory-store';
import type { CompanionRecord } from './companion-record';
import type { JournalLedger } from './journal-ledger';

/** Words a record as one plain sentence (the host's catalog); null = not a journal fact. */
export interface FactWording {
  sentence(record: CompanionRecord): string | null;
}

/** Only the open card is read here. */
export interface StandingCard {
  card(): Promise<MemoryCard | null>;
}

/** What the day's conversation opens with; null when nothing happened since the last turn. */
export interface CatchUpRecap {
  readonly facts: readonly JournalFact[];
  /** The standing card, attached when it is open (§6.1). */
  readonly card: MemoryCard | null;
}

export interface CatchUpResult {
  /** The facts this start added; the host writes them into the daily note and marks them written. */
  readonly added: readonly JournalFact[];
  readonly recap: CatchUpRecap | null;
}

export class CatchUp {
  constructor(
    private readonly ledger: JournalLedger,
    private readonly wording: FactWording,
    private readonly memory: StandingCard,
  ) {}

  /** `records` may hold anything the engine kept; `day` is the daily note the facts go to (`YYYY-MM-DD`). */
  async run(records: readonly CompanionRecord[], day: string): Promise<CatchUpResult> {
    const since = await this.ledger.stamp();
    const known = await this.ledger.knownKeys();
    const fresh = records.filter((record) => (since === null || record.at > since) && !known.has(record.id));
    const ordered = [...fresh].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const facts = ordered.flatMap((record) => this.factOf(record, day));
    const stamp = ordered.length === 0 ? since : ordered[ordered.length - 1]!.at;
    const added = await this.ledger.record(facts, stamp);
    if (added.length === 0) return { added, recap: null };
    return { added, recap: { facts: added, card: await this.memory.card() } };
  }

  private factOf(record: CompanionRecord, day: string): JournalFact[] {
    const sentence = this.wording.sentence(record);
    if (sentence === null) return [];
    const label = record.ticket ?? record.id;
    return [{ key: record.id, day, at: record.at, sentence, source: { label, target: record.target }, written: false }];
  }
}
