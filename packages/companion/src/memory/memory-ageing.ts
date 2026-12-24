/**
 * Memory lines age (req-542): each line carries its source, its date and its last use. A line
 * unused for {@link AGEING_DAYS} days (configurable by the host) comes back on the standing card as *keep or
 * drop?*; keeping resets its date, dropping removes it from `memory.md`. A pinned line never ages, an undated
 * row (written before the line form had dates) neither: there is nothing to count from. Pure over the
 * entries of `memory.md` and the uses the companion's state keeps.
 */
import type { AgeingLine, LineUse } from '../core/memory-store';
import type { MemoryEntry } from './memory-entries';

/** The default span after which an unused line asks *keep or drop?*. */
export const AGEING_DAYS = 60;

const DAY_MS = 86_400_000;

/** Whole days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The newest of the dates a line has (null ones left out). */
function newest(dates: readonly (string | null)[]): string | null {
  return dates.reduce<string | null>((best, date) => (date !== null && (best === null || date > best) ? date : best), null);
}

/** The entry as an ageing line when its last sign of life is more than `days` days before `today`; null otherwise. */
function ageingOf(entry: MemoryEntry, use: LineUse | undefined, today: string, days: number): AgeingLine | null {
  const known: Pick<LineUse, 'source' | 'lastUse'> & { readonly since: string | null } = use ?? { source: null, since: null, lastUse: null };
  const since = newest([entry.date, known.since]);
  const alive = newest([since, known.lastUse]);
  if (entry.pinned || since === null || alive === null) return null;
  const unused = daysBetween(alive, today);
  return unused > days ? { key: entry.key, lesson: entry.lesson, source: known.source, since, lastUse: known.lastUse, unusedDays: unused } : null;
}

/** The lines whose last sign of life is more than `days` days before `today`, the longest unused first. */
export function ageingLines(entries: readonly MemoryEntry[], uses: readonly LineUse[], today: string, days: number = AGEING_DAYS): readonly AgeingLine[] {
  const byKey = new Map(uses.map((use) => [use.key, use]));
  const seen = new Set<string>();
  const ageing: AgeingLine[] = [];
  for (const entry of entries) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    const line = ageingOf(entry, byKey.get(entry.key), today, days);
    if (line !== null) ageing.push(line);
  }
  return ageing.sort((a, b) => b.unusedDays - a.unusedDays);
}
