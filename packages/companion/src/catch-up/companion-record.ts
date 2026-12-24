/**
 * An engine record as the catch-up reads it (req-541): fields, never sentences, so nothing a
 * worker or a page wrote can reach Pia's memory through it (§6.2, §7.4). The host maps the engine's own
 * records (`pia-events/`, the answered questions) onto this shape; the core imports no engine type.
 */

/** What happened: a ticket reached Done, reached the owner, a worker asked, a question was answered, a run failed. */
export type CompanionRecordKind = 'done' | 'handed-to-owner' | 'question' | 'answered' | 'failed';

export interface CompanionRecord {
  /** Unique and stable per record (the engine's event id); the journal fact's key. */
  readonly id: string;
  /** ISO stamp of the record. */
  readonly at: string;
  readonly kind: CompanionRecordKind;
  /** The ticket it concerns, e.g. `T-0042`; null when none. */
  readonly ticket: string | null;
  /** The ticket's title as the board knows it; null when unknown. */
  readonly title: string | null;
  /** The persona that acted (asked, failed); null when none. */
  readonly name: string | null;
  /** Where the fact's link opens (the host's link to the ticket or the record). */
  readonly target: string;
}
