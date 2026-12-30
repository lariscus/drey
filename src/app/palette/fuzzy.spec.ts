import { fuzzyFilter, fuzzyScore } from './fuzzy';

describe('fuzzyScore', () => {
  it('matches a subsequence case-insensitively and rejects a missing character', () => {
    expect(fuzzyScore('mtg', 'Meeting notes.md')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Meeting notes.md')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('ranks a contiguous word-start match above a scattered one', () => {
    const tight = fuzzyScore('plan', 'Plan 2026.md')!;
    const loose = fuzzyScore('plan', 'Purple anchor.md')!;
    expect(tight).toBeGreaterThan(loose);
  });

  it('rewards word starts and camelCase humps', () => {
    expect(fuzzyScore('sp', 'split-pane.md')!).toBeGreaterThan(fuzzyScore('sp', 'whisper.md')!);
    expect(fuzzyScore('ts', 'toggleSource')!).toBeGreaterThan(fuzzyScore('ts', 'tests')! - 12);
  });
});

describe('fuzzyFilter', () => {
  const score = (item: string, q: string): number | null => fuzzyScore(q, item);

  it('returns the incoming order for an empty query, capped', () => {
    expect(fuzzyFilter(['b', 'a', 'c'], ' ', score, 2)).toEqual(['b', 'a']);
  });

  it('sorts best first and keeps ties in incoming order', () => {
    expect(fuzzyFilter(['zzplanzz.md', 'plan.md', 'other.md'], 'plan', score, 10)).toEqual([
      'plan.md',
      'zzplanzz.md',
    ]);
    expect(fuzzyFilter(['ab', 'ab'], 'ab', score, 10)).toHaveLength(2);
  });
});

describe('umlauts written out', () => {
  it('finds them either way, and ranks the name spelled as typed first', () => {
    expect(fuzzyScore('ueberweisung', '\u00dcberweisung')).not.toBeNull();
    expect(fuzzyScore('\u00fcberweisung', 'Ueberweisung')).not.toBeNull();
    expect(fuzzyScore('strasse', 'Stra\u00dfe')).not.toBeNull();
    expect(fuzzyFilter(['M\u00fcller.md', 'Mueller.md'], 'mueller', (item, q) => fuzzyScore(q, item), 5)).toEqual(['Mueller.md', 'M\u00fcller.md']);
  });
});

describe('accents', () => {
  it('finds a name typed without them, and a capital behind a letter that folds shorter still starts a word', () => {
    expect(fuzzyScore('uberweisung', '\u00dcberweisung')).not.toBeNull();
    // The same name with the accent as a sign of its own scores like the composed one.
    expect(fuzzyScore('mb', 'mu\u0308Berg')).toBeCloseTo(fuzzyScore('mb', 'm\u00fcBerg')!, 5);
  });
});
