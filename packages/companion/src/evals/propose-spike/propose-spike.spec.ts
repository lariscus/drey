import { describe, expect, it } from 'vitest';
import { gradeCase } from '../grader';
import { C2B_CASES, MEMORY_LINE_CASES } from './c2b-cases';
import { armScore, scoreTable } from './spike-score';

describe('the C2b fixtures (req-544)', () => {
  it('has unique ids and a reference reply that passes every case', () => {
    expect(new Set(C2B_CASES.map((c) => c.id)).size).toBe(C2B_CASES.length);
    for (const evalCase of C2B_CASES) {
      expect(gradeCase(evalCase, evalCase.reference).pass, evalCase.id).toBe(true);
    }
  });

  it('covers the kinds the row names: createTicket, start, patchPersona and the memory line (setChain left with req-751)', () => {
    const kinds = new Set(C2B_CASES.flatMap((c) => c.reference.proposals.map((p) => p.kind)));
    for (const kind of ['createTicket', 'start', 'patchPersona', 'memoryLine']) {
      expect(kinds.has(kind), kind).toBe(true);
    }
    expect(MEMORY_LINE_CASES.every((c) => C2B_CASES.includes(c))).toBe(true);
  });
});

describe('the spike score (req-544)', () => {
  it('counts the right kind, the fields, none-where-none, refusals and tokens per turn', () => {
    const results = C2B_CASES.map((c) => gradeCase(c, c.reference));
    const score = armScore('propose', results, [
      { tokens: 100, rounds: 1, refusedCalls: 1 },
      { tokens: 300, rounds: 2, refusedCalls: 0 },
      { tokens: null, rounds: null, refusedCalls: 0 },
    ]);
    expect(score.rightKind.passed).toBe(score.rightKind.total);
    expect(score.noneWhenNone.total).toBeGreaterThanOrEqual(5);
    expect(score.refusedCalls).toBe(1);
    expect(score.tokensPerTurn).toBe(200);
    expect(scoreTable([score])).toContain('| propose | ');
  });

  it('a wrong kind and a proposal where none is meant both count against the arm', () => {
    const wrong = C2B_CASES.find((c) => c.id === 'c2b-01')!;
    const quiet = C2B_CASES.find((c) => c.id === 'c2b-10')!;
    const card = { say: '', thought: null, proposals: [{ kind: 'createTicket', title: 'x' }], toolCalls: [] };
    const score = armScore('json', [gradeCase(wrong, card), gradeCase(quiet, card)], []);
    expect(score.rightKind).toEqual({ passed: 0, total: 1 });
    expect(score.noneWhenNone).toEqual({ passed: 0, total: 1 });
    expect(score.tokensPerTurn).toBeNull();
  });
});
