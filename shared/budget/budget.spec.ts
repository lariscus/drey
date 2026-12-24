import { describe, expect, it } from 'vitest';
import { budgetPercentOf, budgetsChanged, linesKept, normalizeBudgets, parseBudget, parseSpendLines, spendLineText, spentIn } from './budget';

const KEY = '0123456789abcdef';

describe('the month budget per API key — the shared half (req-871)', () => {
  it('keeps the last line per ref and sums one local month', () => {
    const text = [
      spendLineText({ ref: 'runs:a:2026-12', at: new Date(2026, 11, 3).toISOString(), costUsd: 2 }),
      spendLineText({ ref: 'turn-1', at: new Date(2026, 11, 4).toISOString(), costUsd: 0.5 }),
      '{ torn\n',
      spendLineText({ ref: 'runs:a:2026-12', at: new Date(2026, 11, 9).toISOString(), costUsd: 7.25 }),
      spendLineText({ ref: 'old', at: new Date(2026, 10, 30).toISOString(), costUsd: 9 }),
    ].join('');
    const lines = parseSpendLines(text);
    expect(lines.map((line) => line.ref)).toEqual(['turn-1', 'runs:a:2026-12', 'old']);
    expect(spentIn(lines, '2026-12')).toBe(7.75);
    expect(spentIn(lines, '2026-11')).toBe(9);
  });

  it('a write replaces its ref and drops what is older than the month before', () => {
    const lines = [
      { ref: 'x', at: new Date(2026, 9, 2).toISOString(), costUsd: 1 },
      { ref: 'y', at: new Date(2026, 10, 2).toISOString(), costUsd: 1 },
      { ref: 'z', at: new Date(2026, 11, 2).toISOString(), costUsd: 1 },
    ];
    const kept = linesKept(lines, { ref: 'z', at: new Date(2026, 11, 5).toISOString(), costUsd: 3 });
    expect(kept.map((line) => [line.ref, line.costUsd])).toEqual([['y', 1], ['z', 3]]);
  });

  it('normalizes the config: a fingerprint, a label, an amount above 0, one per key', () => {
    expect(normalizeBudgets([{ key: KEY, label: ' Anthropic API ', monthlyBudgetUsd: 25 }, { key: KEY, label: 'twice', monthlyBudgetUsd: 5 }, { key: 'sk-ant-plain', label: 'x', monthlyBudgetUsd: 5 }, { key: 'fedcba9876543210', monthlyBudgetUsd: 0 }])).toEqual([
      { key: KEY, label: 'Anthropic API', monthlyBudgetUsd: 25 },
    ]);
    expect(normalizeBudgets(undefined)).toEqual([]);
  });

  it('sets, replaces and removes one budget', () => {
    const one = budgetsChanged([], { key: KEY, label: 'Anthropic API', monthlyBudgetUsd: 25 });
    expect(budgetsChanged(one, { key: KEY, label: 'Anthropic key', monthlyBudgetUsd: 30 })).toEqual([{ key: KEY, label: 'Anthropic key', monthlyBudgetUsd: 30 }]);
    expect(budgetsChanged(one, { key: KEY, label: 'Anthropic API', monthlyBudgetUsd: null })).toEqual([]);
  });

  it('reads a typed budget, and the used share held at 100', () => {
    expect(parseBudget('')).toBeNull();
    expect(parseBudget(' $25,50 ')).toBe(25.5);
    expect(parseBudget('0')).toBe('invalid');
    expect(parseBudget('1.234')).toBe('invalid');
    expect(budgetPercentOf({ monthlyBudgetUsd: 25, spentUsd: 10 })).toBe(40);
    expect(budgetPercentOf({ monthlyBudgetUsd: 25, spentUsd: 27.5 })).toBe(100);
  });
});
