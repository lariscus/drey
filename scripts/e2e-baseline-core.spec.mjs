import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { collectOutcomes, compareToBaseline, formatSummary, testKey, verdictOf } from './e2e-baseline-core.mjs';

/** A Playwright JSON report in miniature: a file suite, a describe inside it, specs with one test each. */
const spec = (file, title, status) => ({ title, file, tests: [{ status, results: [] }] });
function report() {
  return {
    suites: [
      {
        title: 'a.spec.ts',
        file: 'a.spec.ts',
        specs: [spec('a.spec.ts', 'plain green', 'expected'), spec('a.spec.ts', 'plain red', 'unexpected')],
        suites: [{ title: 'group › one', file: 'a.spec.ts', specs: [spec('a.spec.ts', 'inside', 'expected')] }],
      },
      {
        title: 'flow/b.spec.ts',
        file: 'flow/b.spec.ts',
        specs: [spec('flow/b.spec.ts', 'parked', 'skipped'), spec('flow/b.spec.ts', 'retried', 'flaky')],
      },
    ],
  };
}
const baseline = (over = {}) => ({ red: [], skipped: [], unsteady: [], ...over });
const names = (list) => list.map((item) => item.test);

describe('the key', () => {
  it('joins file and title path the same way for a report and a seed', () => {
    expect(testKey('a\\b.spec.ts', ['group', 'test'])).toBe('a/b.spec.ts:group › test');
    const outcomes = collectOutcomes(report());
    expect([...outcomes.keys()]).toEqual([
      'a.spec.ts:plain green',
      'a.spec.ts:plain red',
      'a.spec.ts:group › one › inside',
      'flow/b.spec.ts:parked',
      'flow/b.spec.ts:retried',
    ]);
  });

  it('reads outcomes: unexpected is red, skipped is skipped, flaky is its own', () => {
    const outcomes = collectOutcomes(report());
    expect(outcomes.get('a.spec.ts:plain red')).toBe('red');
    expect(outcomes.get('flow/b.spec.ts:parked')).toBe('skipped');
    expect(outcomes.get('flow/b.spec.ts:retried')).toBe('flaky');
  });

  it('takes the worst outcome when one key runs twice', () => {
    const twice = { suites: [{ title: 'x.spec.ts', specs: [spec('x.spec.ts', 't', 'expected'), spec('x.spec.ts', 't', 'unexpected')] }] };
    expect(collectOutcomes(twice).get('x.spec.ts:t')).toBe('red');
  });
});

describe('the comparison', () => {
  it('reports a red and a skipped test the baseline does not know', () => {
    const result = compareToBaseline(report(), baseline());
    expect(names(result.newRed)).toEqual(['a.spec.ts:plain red']);
    expect(names(result.newSkipped)).toEqual(['flow/b.spec.ts:parked']);
    expect(names(result.flaky)).toEqual(['flow/b.spec.ts:retried']);
    expect(verdictOf(result).ok).toBe(false);
  });

  it('lets a red test that is red in the baseline pass, with its reason', () => {
    const result = compareToBaseline(
      report(),
      baseline({ red: [{ test: 'a.spec.ts:plain red', why: 'req-1' }], skipped: [{ test: 'flow/b.spec.ts:parked', why: 'parked' }] }),
    );
    expect(result.newRed).toEqual([]);
    expect(result.newSkipped).toEqual([]);
    expect(verdictOf(result)).toEqual({ ok: true, problems: [] });
  });

  it('calls a baseline test that is green fixed, and a skipped one that runs unskipped; both fail unless --allow-stale', () => {
    const base = baseline({
      red: [{ test: 'a.spec.ts:plain green', why: 'old' }, { test: 'a.spec.ts:plain red', why: 'r' }],
      skipped: [{ test: 'a.spec.ts:group › one › inside', why: 's' }, { test: 'flow/b.spec.ts:parked', why: 'p' }],
    });
    const result = compareToBaseline(report(), base);
    expect(result.fixed).toEqual([{ test: 'a.spec.ts:plain green', why: 'old' }]);
    expect(result.unskipped).toEqual([{ test: 'a.spec.ts:group › one › inside', why: 's' }]);
    expect(verdictOf(result).ok).toBe(false);
    expect(verdictOf(result).problems).toEqual(['2 baseline entries to remove']);
    expect(verdictOf(result, { allowStale: true }).ok).toBe(true);
  });

  it('reports a baseline test that no longer exists as missing, except in a partial run', () => {
    const base = baseline({ red: [{ test: 'gone.spec.ts:was red', why: 'x' }, { test: 'a.spec.ts:plain red', why: 'r' }], skipped: [{ test: 'flow/b.spec.ts:parked', why: 'p' }] });
    expect(names(compareToBaseline(report(), base).missing)).toEqual(['gone.spec.ts:was red']);
    expect(compareToBaseline(report(), base, { partial: true }).missing).toEqual([]);
    expect(verdictOf(compareToBaseline(report(), base, { partial: true })).ok).toBe(true);
  });

  it('a red baseline test that is skipped now is a new skipped test', () => {
    const base = baseline({ red: [{ test: 'flow/b.spec.ts:parked', why: 'r' }] });
    expect(names(compareToBaseline(report(), base).newSkipped)).toEqual(['flow/b.spec.ts:parked']);
  });

  it('keeps an unsteady test out of the verdict, red or green, and reports it apart when it is not green', () => {
    const base = baseline({
      red: [{ test: 'a.spec.ts:plain red', why: 'r' }],
      skipped: [{ test: 'flow/b.spec.ts:parked', why: 'p' }],
      unsteady: [{ test: 'a.spec.ts:plain green', why: 'u1' }, { test: 'flow/b.spec.ts:retried', why: 'u2' }],
    });
    expect(verdictOf(compareToBaseline(report(), base)).ok).toBe(true);
    const flipped = baseline({ red: [{ test: 'a.spec.ts:plain red', why: 'r' }], skipped: [{ test: 'flow/b.spec.ts:parked', why: 'p' }], unsteady: [{ test: 'a.spec.ts:plain red', why: 'u' }] });
    const result = compareToBaseline(report(), { ...flipped, red: [] });
    expect(result.unsteady).toEqual([{ test: 'a.spec.ts:plain red', why: 'u', outcome: 'red' }]);
    expect(result.newRed).toEqual([]);
  });
});

describe('the summary', () => {
  it('starts with the counts, lists one test per line with its reason, and ends with the verdict', () => {
    const base = baseline({ red: [{ test: 'a.spec.ts:plain red', why: 'req-1' }, { test: 'a.spec.ts:plain green', why: 'old' }] });
    const result = compareToBaseline(report(), base);
    const text = formatSummary(result, verdictOf(result));
    const lines = text.split('\n');
    expect(lines[0]).toBe('e2e baseline: 2 passed, 1 red, 1 skipped, 1 flaky (green on retry)');
    expect(text).toContain('  a.spec.ts:plain green  [old]');
    expect(text).toContain('  flow/b.spec.ts:parked');
    expect(lines.at(-1)).toBe('e2e baseline: FAILED, 1 new skipped test(s); 1 baseline entry to remove');
  });
});

describe('the shipped baseline', () => {
  const file = JSON.parse(readFileSync(new URL('../e2e/baseline.json', import.meta.url), 'utf8'));
  it('has a reason for every entry, no key twice, and no test in two lists', () => {
    const all = [...file.red, ...file.unsteady, ...file.skipped];
    for (const entry of all) {
      expect(entry.why, entry.test).toMatch(/\S/);
      expect(entry.test, entry.test).toMatch(/^[^\\]+\.spec\.ts:.+/);
    }
    expect(new Set(all.map((entry) => entry.test)).size).toBe(all.length);
  });
});
