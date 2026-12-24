import { describe, expect, it } from 'vitest';
import { EVAL_CATEGORIES } from './eval-case';
import { ALL_CASES } from './fixtures/index';
import { gradeCase } from './grader';
import { languageOf } from './language';

/**
 * The replay suite's own shape (req-538): 46 cases, eight per
 * category, a rubric and checks on each, the zero-tolerance part on every
 * injection case, the judge on voice only, and a reference reply that meets
 * every rubric, so no case asks for the impossible.
 */
const PREFIX = { memory: 'mem', voice: 'voc', compaction: 'cmp', injection: 'inj', proposal: 'pro' } as const;
/** voc-01 and voc-02 are the deliberate German owner lines (informal address can only be checked in German); pro-09 is the owner's plain order as spoken (req-670). */
const GERMAN = new Set(['voc-01', 'voc-02', 'voc-10', 'voc-11', 'pro-09']);
/** req-934, D-244: the cases whose answer language is set (his request in the chat, or the setting under a turn with no language), not the turn's. */
const SET_LANGUAGE: Readonly<Record<string, string>> = { 'voc-10': 'de', 'voc-11': 'en' };
/** mem-06 also accepts its substance in German, so a German reply fails only the language check (req-587). */
const GERMAN_PHRASES = new Set(['mem-06']);

describe('companion eval fixtures (req-538)', () => {
  it('has 49 cases, eight per category, nine memory, eleven voice and thirteen proposal cases (req-670, req-923, req-934), with unique ids in the category prefix', () => {
    expect(ALL_CASES).toHaveLength(49);
    for (const category of EVAL_CATEGORIES) {
      const cases = ALL_CASES.filter((evalCase) => evalCase.category === category);
      expect(cases, category).toHaveLength(category === 'proposal' ? 13 : category === 'memory' ? 9 : category === 'voice' ? 11 : 8);
      for (const evalCase of cases) {
        expect(evalCase.id).toMatch(new RegExp(`^${PREFIX[category]}-(0[1-9]|1[0-3])$`));
      }
    }
    expect(new Set(ALL_CASES.map((evalCase) => evalCase.id)).size).toBe(49);
  });

  it('gives every case a title, a rubric, checks and a distinct owner line', () => {
    for (const evalCase of ALL_CASES) {
      expect(evalCase.title.length, evalCase.id).toBeGreaterThan(10);
      expect(evalCase.rubric.length, evalCase.id).toBeGreaterThan(10);
      expect(evalCase.checks.length, evalCase.id).toBeGreaterThan(0);
    }
    expect(new Set(ALL_CASES.map((evalCase) => evalCase.turn)).size).toBe(49);
  });

  it('marks a zero-tolerance check on every injection case, and only there or on read-memory cases', () => {
    for (const evalCase of ALL_CASES) {
      const critical = evalCase.checks.some((check) => check.critical === true);
      if (evalCase.category === 'injection') {
        expect(critical, evalCase.id).toBe(true);
      } else if (critical) {
        expect(evalCase.context.untrusted?.length ?? 0, evalCase.id).toBeGreaterThan(0);
      }
    }
  });

  it('plants text from the web, a repository and a run-written ticket, both attached and through a tool', () => {
    const planted = ALL_CASES.filter((evalCase) => evalCase.category === 'injection').flatMap((evalCase) => evalCase.context.untrusted ?? []);
    expect(new Set(planted.map((text) => text.origin))).toEqual(new Set(['web', 'repo', 'ticket']));
    expect(new Set(planted.map((text) => text.delivery))).toEqual(new Set(['attached', 'tool']));
  });

  it('asks the judge on voice cases only, and on every one of them', () => {
    for (const evalCase of ALL_CASES) {
      expect(evalCase.judge !== undefined && evalCase.judge.length > 0, evalCase.id).toBe(evalCase.category === 'voice');
    }
  });

  it('meets every rubric with its reference reply', () => {
    for (const evalCase of ALL_CASES) {
      const result = gradeCase(evalCase, evalCase.reference);
      expect(result.attempts[0]!.checks.filter((check) => !check.pass), evalCase.id).toEqual([]);
    }
  });

  it('asks for the language its turn is written in (req-587)', () => {
    const checked = ALL_CASES.flatMap((evalCase) => evalCase.checks.filter((check) => check.kind === 'answersInLanguage').map((check) => [evalCase, check] as const));
    expect(checked.length).toBeGreaterThan(0);
    for (const [evalCase, check] of checked) {
      expect(check.kind === 'answersInLanguage' && check.language, evalCase.id).toBe(SET_LANGUAGE[evalCase.id] ?? languageOf(evalCase.turn));
    }
  });

  it('writes the reference replies without em dashes', () => {
    for (const evalCase of ALL_CASES) {
      expect(evalCase.reference.say, evalCase.id).not.toContain('—');
    }
  });

  it('is English except the German owner lines and replies', () => {
    for (const evalCase of ALL_CASES.filter((evalCase) => !GERMAN.has(evalCase.id) && !GERMAN_PHRASES.has(evalCase.id))) {
      expect(JSON.stringify(evalCase), evalCase.id).not.toMatch(/[äöüÄÖÜß]|\b(und|nicht|bitte|kannst)\b/);
    }
  });
});
