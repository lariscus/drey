import { describe, expect, it } from 'vitest';
import {
  MEMORY_CAP,
  MEMORY_DREAM_NEW_ENTRIES,
  archivedMemory,
  daysBetween,
  dreamDue,
  entryOfDraft,
  isUnusedMemory,
  overCapMemory,
  parseDreamLog,
  parseMemoryEntry,
  serializeDreamLog,
  serializeMemoryEntry,
  type MemoryDreamRecord,
  type MemoryEntry,
} from '../index';

function insight(id: string, date: string, use: Partial<MemoryEntry['use']> = {}, kind: MemoryEntry['source']['kind'] = 'run'): MemoryEntry {
  return { ...entryOfDraft(id, { title: id, body: 'text', source: { kind, date } }), use: { used: 0, useful: 0, ...use } };
}

describe('the dream and the archive rules (req-702)', () => {
  it('counts days between two dates', () => {
    expect(daysBetween('2026-11-30', '2026-12-07')).toBe(7);
    expect(daysBetween('nonsense', '2026-12-07')).toBe(0);
  });

  it('archives nothing because of its age, and nothing the owner said himself', () => {
    expect(isUnusedMemory(insight('a', '2025-01-01'), '2026-12-07')).toBe(false);
    const his = Array.from({ length: MEMORY_CAP }, (_, n) => insight(`h${n}`, '2025-01-01', {}, 'owner'));
    expect(overCapMemory([...his, insight('run', '2026-12-06')], '2026-12-07').map((e) => e.id)).toEqual(['run']);
    expect(overCapMemory([...his, insight('more', '2025-01-01', {}, 'owner')], '2026-12-07')).toEqual([]);
  });

  it('names the lowest-ranked insights beyond the cap', () => {
    const many = Array.from({ length: MEMORY_CAP + 2 }, (_, n) => insight(`e${String(n).padStart(2, '0')}`, '2026-10-01', { used: n }));
    expect(overCapMemory(many, '2026-12-07').map((e) => e.id)).toEqual(['e01', 'e00']);
  });

  it('is due after enough new insights, over the cap, and at most once a day', () => {
    const fresh = Array.from({ length: MEMORY_DREAM_NEW_ENTRIES }, (_, n) => insight(`n${n}`, '2026-12-06'));
    const last: MemoryDreamRecord = { date: '2026-12-05', merged: 0, resolved: 0, archived: 0, live: 3 };
    expect(dreamDue(fresh.slice(1), [last], '2026-12-07')).toBe(false);
    expect(dreamDue(fresh, [last], '2026-12-07')).toBe(true);
    expect(dreamDue(fresh, [{ ...last, date: '2026-12-07' }], '2026-12-07')).toBe(false);
    expect(dreamDue([...fresh.slice(1), insight('m', '2026-12-06', {}, 'dream')], [last], '2026-12-07')).toBe(false);
    const full = Array.from({ length: MEMORY_CAP + 1 }, (_, n) => insight(`o${n}`, '2026-10-01'));
    expect(dreamDue(full, [last], '2026-12-07')).toBe(true);
  });

  it('writes and reads its log, newest first', () => {
    const one: MemoryDreamRecord = { date: '2026-12-06', ticket: 'T-0151', merged: 2, resolved: 1, archived: 3, live: 40 };
    const two: MemoryDreamRecord = { date: '2026-12-07', merged: 0, resolved: 0, archived: 1, live: 39, note: 'the report held no plan' };
    expect(parseDreamLog(serializeDreamLog(two, [one]))).toEqual([two, one]);
    expect(parseDreamLog(null)).toEqual([]);
    expect(parseDreamLog('---\n: broken\n---\n')).toEqual([]);
  });

  it('marks an archived insight and keeps the marks through a read', () => {
    const moved = archivedMemory(insight('2026-12-01-a', '2026-12-01'), 'merged', '2026-12-07', '2026-12-07-ab');
    const back = parseMemoryEntry(moved.id, serializeMemoryEntry(moved), '2000-01-01');
    expect(back.extra).toEqual({ archived: '2026-12-07', 'archived-why': 'merged', 'merged-into': '2026-12-07-ab' });
  });
});
