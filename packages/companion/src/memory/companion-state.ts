/**
 * The companion's own state file (req-541): the standing card, the journal facts with their written flag,
 * the stamp of the last record caught up, and the next line id. JSON, versioned; a file that does not parse
 * reads as empty (the card, the pending facts and the stamp are gone; the host says so in its log). Where
 * it lives is the host's choice.
 */
import type { CardLine, FactSource, JournalFact, LineUse, MemoryCard } from '../core/memory-store';

export interface CompanionState {
  readonly version: 1;
  /** ISO stamp of the newest record the catch-up has taken; null = never caught up. */
  readonly stamp: string | null;
  readonly nextLine: number;
  readonly card: MemoryCard | null;
  readonly facts: readonly JournalFact[];
  /** req-542: source, date and last use of the `memory.md` lines; a file written before reads as none. */
  readonly uses: readonly LineUse[];
}

export const EMPTY_STATE: CompanionState = { version: 1, stamp: null, nextLine: 1, card: null, facts: [], uses: [] };

/** Written facts kept for their keys; pending ones are never pruned. */
export const WRITTEN_FACTS_KEPT = 500;

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function lineOf(value: unknown): CardLine | null {
  if (!isRecord(value)) return null;
  const [id, text, source, model, at] = [str(value['id']), str(value['text']), str(value['source']), str(value['model']), str(value['at'])];
  if (id === null || text === null || source === null || model === null || at === null) return null;
  return { id, text, source, model, at, ticket: str(value['ticket']) };
}

function cardOf(value: unknown): MemoryCard | null {
  if (!isRecord(value) || !Array.isArray(value['lines'])) return null;
  const day = str(value['day']);
  const lines = value['lines'].map(lineOf).filter((line): line is CardLine => line !== null);
  return day === null || lines.length === 0 ? null : { day, lines };
}

function sourceOf(value: unknown): FactSource | null {
  if (!isRecord(value)) return null;
  const [label, target] = [str(value['label']), str(value['target'])];
  return label === null || target === null ? null : { label, target };
}

function factOf(value: unknown): JournalFact | null {
  if (!isRecord(value)) return null;
  const [key, day, at, sentence] = [str(value['key']), str(value['day']), str(value['at']), str(value['sentence'])];
  const source = sourceOf(value['source']);
  if (key === null || day === null || at === null || sentence === null || source === null) return null;
  return { key, day, at, sentence, source, written: value['written'] === true };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function useOf(value: unknown): LineUse | null {
  if (!isRecord(value)) return null;
  const [key, since, lastUse] = [str(value['key']), str(value['since']), str(value['lastUse'])];
  if (key === null || since === null || !DAY.test(since)) return null;
  return { key, source: str(value['source']), since, lastUse: lastUse !== null && DAY.test(lastUse) ? lastUse : null };
}

/** Reads the file's text; anything unreadable reads as the empty state. */
export function parseCompanionState(text: string | null): CompanionState {
  if (text === null) return EMPTY_STATE;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return EMPTY_STATE;
  }
  if (!isRecord(raw) || raw['version'] !== 1) return EMPTY_STATE;
  const nextLine = typeof raw['nextLine'] === 'number' && Number.isInteger(raw['nextLine']) && raw['nextLine'] > 0 ? raw['nextLine'] : 1;
  const facts = Array.isArray(raw['facts']) ? raw['facts'].map(factOf).filter((fact): fact is JournalFact => fact !== null) : [];
  const uses = Array.isArray(raw['uses']) ? raw['uses'].map(useOf).filter((use): use is LineUse => use !== null) : [];
  return { version: 1, stamp: str(raw['stamp']), nextLine, card: cardOf(raw['card']), facts, uses };
}

/** The pending facts and the newest written ones, oldest first. */
export function prunedFacts(facts: readonly JournalFact[]): readonly JournalFact[] {
  const written = facts.filter((fact) => fact.written);
  const dropped = new Set(written.slice(0, Math.max(0, written.length - WRITTEN_FACTS_KEPT)));
  return facts.filter((fact) => !dropped.has(fact));
}

export function serializeCompanionState(state: CompanionState): string {
  return `${JSON.stringify({ ...state, facts: prunedFacts(state.facts) }, null, 2)}\n`;
}
