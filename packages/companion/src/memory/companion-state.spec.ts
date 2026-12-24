import type { JournalFact } from '../core/memory-store';
import { EMPTY_STATE, WRITTEN_FACTS_KEPT, parseCompanionState, prunedFacts, serializeCompanionState } from './companion-state';

function factOf(n: number, written: boolean): JournalFact {
  return { key: `e-${n}`, day: '2026-11-25', at: `2026-11-25T00:00:${String(n % 60).padStart(2, '0')}.000Z`, sentence: `Fact ${n}.`, source: { label: 'T-1', target: 't' }, written };
}

describe('companion state file', () => {
  it('reads a missing, broken or foreign file as the empty state', () => {
    expect(parseCompanionState(null)).toEqual(EMPTY_STATE);
    expect(parseCompanionState('{ not json')).toEqual(EMPTY_STATE);
    expect(parseCompanionState('{"version":2}')).toEqual(EMPTY_STATE);
    expect(parseCompanionState('[]')).toEqual(EMPTY_STATE);
  });

  it('round-trips a state and drops malformed lines and facts', () => {
    const state = {
      version: 1 as const,
      stamp: '2026-11-25T10:00:00.000Z',
      nextLine: 4,
      card: { day: '2026-11-25', lines: [{ id: 'l-3', text: 'x', source: 's', ticket: null, model: 'm', at: '2026-11-25T09:00:00.000Z' }] },
      facts: [factOf(1, false)],
      uses: [{ key: 'tests first', source: 'Conversation', since: '2026-11-20', lastUse: '2026-11-24' }],
    };
    expect(parseCompanionState(serializeCompanionState(state))).toEqual(state);
    const broken = JSON.parse(serializeCompanionState(state)) as Record<string, unknown>;
    broken['facts'] = [{ key: 'e-1' }, ...(broken['facts'] as unknown[])];
    broken['card'] = { day: '2026-11-25', lines: [{ id: 'l-9' }] };
    expect(parseCompanionState(JSON.stringify(broken))).toMatchObject({ card: null, facts: [factOf(1, false)] });
  });

  it('reads a file written before req-542 with no uses, and drops a use without a day', () => {
    const before = JSON.stringify({ version: 1, stamp: null, nextLine: 1, card: null, facts: [] });
    expect(parseCompanionState(before).uses).toEqual([]);
    const odd = JSON.stringify({ version: 1, uses: [{ key: 'a', since: 'yesterday' }, { key: 'b', since: '2026-11-01', lastUse: 'never' }] });
    expect(parseCompanionState(odd).uses).toEqual([{ key: 'b', source: null, since: '2026-11-01', lastUse: null }]);
  });

  it('keeps every pending fact and only the newest written ones', () => {
    const facts = [...Array.from({ length: WRITTEN_FACTS_KEPT + 5 }, (_, n) => factOf(n, true)), factOf(9999, false)];
    const kept = prunedFacts(facts);
    expect(kept).toHaveLength(WRITTEN_FACTS_KEPT + 1);
    expect(kept[0]!.key).toBe('e-5');
    expect(kept.at(-1)!.key).toBe('e-9999');
  });
});
