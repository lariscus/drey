/**
 * The dream's files (req-702, ADR-0127 rule 4, D10): its log `dreams.md` beside the insights — what each dream did,
 * newest first, the last one on the Memory page — the marks an archived insight carries, and when a dream is
 * due: at most once a day, after {@link MEMORY_DREAM_NEW_ENTRIES} new insights or when the memory is over its
 * cap. Whether the slot is free and no other dream runs is the engine's to judge. Pure but for the YAML.
 */
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { MEMORY_DREAM_NEW_ENTRIES, type MemoryEntry } from './memory-entry';
import { overCapMemory } from './memory-rank';
import { frontmatterBlock } from '../../../../shared/frontmatter-end';

/** Why an insight went into the archive. */
export type MemoryArchiveWhy = 'merged' | 'resolved' | 'unused' | 'over-cap' | 'dream' | 'refuted' | 'deleted';

/** One dream, as its log keeps it. */
export interface MemoryDreamRecord {
  /** `YYYY-MM-DD`, the day it was applied. */
  readonly date: string;
  /** The dream job's ticket; absent when none ran (never written today, kept as read). */
  readonly ticket?: string;
  /** Insights folded into a merged one. */
  readonly merged: number;
  /** Contradictions resolved (one per group of insights that disagreed). */
  readonly resolved: number;
  /** Insights archived as no longer used, over the cap, or by the dream's own judgement. */
  readonly archived: number;
  /** Insights live after it. */
  readonly live: number;
  /** One line when the dream's report held no usable plan, so only the rules of code ran. */
  readonly note?: string;
}

/** How many dreams the log keeps. */
export const MEMORY_DREAM_LOG_MAX = 30;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

function textOf(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  return value instanceof Date ? value.toISOString().slice(0, 10) : '';
}

function recordOf(raw: unknown): MemoryDreamRecord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const date = textOf(obj['date']);
  if (!DAY.test(date)) {
    return null;
  }
  const ticket = textOf(obj['ticket']);
  const note = textOf(obj['note']);
  return { date, ...(ticket === '' ? {} : { ticket }), merged: count(obj['merged']), resolved: count(obj['resolved']), archived: count(obj['archived']), live: count(obj['live']), ...(note === '' ? {} : { note }) };
}

/** The log's dreams, newest first; a missing or broken file has none. */
export function parseDreamLog(raw: string | null): MemoryDreamRecord[] {
  const block = raw === null ? null : frontmatterBlock(raw.replace(/^\uFEFF/, ''));
  if (block === null) {
    return [];
  }
  try {
    const data: unknown = parseYaml(block.yaml);
    const list = typeof data === 'object' && data !== null ? (data as Record<string, unknown>)['dreams'] : undefined;
    const records = Array.isArray(list) ? list.map(recordOf).filter((r): r is MemoryDreamRecord => r !== null) : [];
    return records.sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    return [];
  }
}

/** The log's text with `record` on top, at most {@link MEMORY_DREAM_LOG_MAX} dreams. */
export function serializeDreamLog(record: MemoryDreamRecord, older: readonly MemoryDreamRecord[]): string {
  const dreams = [record, ...older].slice(0, MEMORY_DREAM_LOG_MAX);
  const front = stringifyYaml({ dreams }, { lineWidth: 0 }).trimEnd();
  return `---\n${front}\n---\n\nWhat each dream of the workspace memory did, newest first. Written by Drey; the insights it moved are in archive/.\n`;
}

/** An insight as the archive keeps it: the same file with the day, the reason and, for a merge or a correction, what took its place. */
export function archivedMemory(entry: MemoryEntry, why: MemoryArchiveWhy, today: string, into?: string): MemoryEntry {
  return { ...entry, extra: { ...entry.extra, archived: today, 'archived-why': why, ...(into === undefined ? {} : { 'merged-into': into }) } };
}

/** The insights stored since the last dream (a dream's own merges do not count); all of them before the first. */
export function newSinceDream(entries: readonly MemoryEntry[], last: MemoryDreamRecord | undefined): number {
  return entries.filter((entry) => entry.source.kind !== 'dream' && (last === undefined || entry.source.date >= last.date)).length;
}

/** Whether the memory wants a dream on `today` (see the module comment). */
export function dreamDue(entries: readonly MemoryEntry[], log: readonly MemoryDreamRecord[], today: string): boolean {
  const last = log[0];
  if (last !== undefined && last.date >= today) {
    return false;
  }
  return overCapMemory(entries, today).length > 0 || newSinceDream(entries, last) >= MEMORY_DREAM_NEW_ENTRIES;
}
