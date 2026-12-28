/**
 * The workspace memory's order by use and its archive rules (req-702, ADR-0127 rule 4, D10). Pure.
 *
 * - **The order** every index and the Memory page show: new insights first (younger than
 *   {@link MEMORY_FRESH_DAYS} days, newest first) — a session cannot use what it never sees —, then by how
 *   often an insight was rated useful, then how often it was used, then by its last use (else its day).
 * - **Age alone moves nothing**: an entry nobody asked for in weeks may be the one that is needed next month. It goes
 *   down in the order, so its title leaves the start of a chat, and the search still finds it.
 * - **Over the cap**: beyond {@link MEMORY_CAP} the lowest-ranked entries leave, never one in the owner's own words.
 */
import { MEMORY_CAP, MEMORY_FRESH_DAYS, type MemoryEntry } from './memory-entry';

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`); 0 when either does not read as a day. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? 0 : Math.round((b - a) / DAY_MS);
}

/** Whether an insight is still new on `today`. */
export function isFreshMemory(entry: MemoryEntry, today: string): boolean {
  return daysBetween(entry.source.date, today) < MEMORY_FRESH_DAYS;
}

/** The day an insight was last touched by a session: its last use, else the day it was stored. */
function lastTouched(entry: MemoryEntry): string {
  const used = entry.use.lastUsed;
  return used !== undefined && used > entry.source.date ? used : entry.source.date;
}

function byUse(a: MemoryEntry, b: MemoryEntry): number {
  return b.use.useful - a.use.useful || b.use.used - a.use.used || lastTouched(b).localeCompare(lastTouched(a));
}

/** The order of the index and the page (see the module comment); one day by id, so the order is stable. */
export function memoryOrder(entries: readonly MemoryEntry[], today: string): MemoryEntry[] {
  return [...entries].sort((a, b) => {
    const fresh = Number(isFreshMemory(b, today)) - Number(isFreshMemory(a, today));
    if (fresh !== 0) {
      return fresh;
    }
    const inner = isFreshMemory(a, today) ? b.source.date.localeCompare(a.source.date) : byUse(a, b);
    return inner || b.source.date.localeCompare(a.source.date) || b.id.localeCompare(a.id);
  });
}

/** Always false: age alone moves nothing (see the module comment). Kept for the callers that still ask. */
export function isUnusedMemory(_entry: MemoryEntry, _today: string): boolean {
  return false;
}

/** The entries beyond the cap, lowest-ranked last in the order; what the owner said or wrote himself stays. */
export function overCapMemory(entries: readonly MemoryEntry[], today: string, cap: number = MEMORY_CAP): MemoryEntry[] {
  const over = Math.max(0, entries.length - cap);
  const others = memoryOrder(entries, today).filter((entry) => entry.source.kind !== 'owner');
  return over === 0 ? [] : others.slice(-over);
}
