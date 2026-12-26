/**
 * `packages/companion` — Pia's companion core (ADR-0118, req-541). Host-neutral: no Drey,
 * Electron, plugin or engine imports; a host hands in its files and its records. This barrel is what a
 * host wires; a module imports `./core` alone.
 */
export * from './core';
export type { CompanionFiles } from './ports/companion-files';
export { FileMemoryStore, type FileMemoryStoreOptions, type MemoryPaths } from './memory/file-memory-store';
export { LESSON_MAX, lessonOf } from './memory/memory-card-rules';
export { MEMORY_LINES_MAX } from './memory/memory-file';
export { KindConsentGate } from './consent/kind-consent-gate';
export { InProcessCardBook } from './consent/in-process-card-book';
export type { CardBook } from './consent/card-book';
export { CatchUp, type CatchUpRecap, type CatchUpResult, type FactWording, type StandingCard } from './catch-up/catch-up';
export type { CompanionRecord, CompanionRecordKind } from './catch-up/companion-record';
export type { JournalLedger } from './catch-up/journal-ledger';
export { JOURNAL_HEADING, journalLine, withJournal } from './journal/journal-section';
export { journalEntriesOf } from './journal/journal-section';
export {
  focusBlock,
  isJournalDay,
  journalIndexLine,
  journalClosedText,
  journalReadText,
  JOURNAL_INDEX_DAYS,
  JOURNAL_READ_DESCRIPTION,
  JOURNAL_READ_TOOL,
  PRECEDENCE_LINE,
} from './journal/companion-layers';
export { AGEING_DAYS, ageingLines, daysBetween } from './memory/memory-ageing';
export { lessonKeyOf, memoryEntriesOf, type MemoryEntry } from './memory/memory-entries';
export { usedKeys } from './memory/memory-use';
export { SEED_IDENTITY, seedIdentity } from './identity/seed-identity';
