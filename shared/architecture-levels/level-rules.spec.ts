import { describe, expect, it } from 'vitest';
import type { ArchitectureFact, ArchitectureFactId, ArchitectureRule, ChangeLevel } from './architecture-fact';
import { DEFAULT_LEVELS } from './change-levels';
import { levelOf, withoutRule, withRule } from './level-rules';
import { parseRules, rulesText } from './rules-file';

const fact = (over: Partial<ArchitectureFact> = {}): ArchitectureFact => {
  const id: ArchitectureFactId = over.fact ?? 'new-component';
  return { fact: id, part: 'plugins/tasks', region: 'plugins/tasks/main', name: 'TaskList', detail: '', level: DEFAULT_LEVELS[id], ...over };
};
const rule = (where: string, level: ChangeLevel, over: Partial<ArchitectureRule> = {}): ArchitectureRule => ({ fact: 'new-component', where, level, since: '2026-12-24', because: 'x', ...over });

describe('which rule decides', () => {
  it.each([
    ['no rule', [], 'list'],
    ['a pattern over the parts', [rule('plugins/*', 'silent')], 'silent'],
    ['the part before a pattern, whatever came later', [rule('plugins/tasks', 'stop'), rule('plugins/*', 'silent', { since: '2026-12-30' })], 'stop'],
    ['the region before its part', [rule('plugins/tasks/main', 'silent'), rule('plugins/tasks', 'stop')], 'silent'],
    ['the newer of two for one place', [rule('plugins/tasks', 'stop', { since: '2026-12-26' }), rule('plugins/tasks', 'silent')], 'stop'],
    ['the later in the file on one day', [rule('plugins/tasks', 'stop'), rule('plugins/tasks', 'silent')], 'silent'],
    ['none for another kind of fact', [rule('plugins/tasks', 'silent', { fact: 'new-region' })], 'list'],
    ['none for another part', [rule('plugins/task', 'silent'), rule('libs/*', 'silent')], 'list'],
  ] as const)('%s', (_name, rules, expected) => {
    expect(levelOf(fact(), rules)).toBe(expected);
  });

  it('applies a rule with a number from that number on', () => {
    const rules = [rule('plugins/*', 'silent', { fact: 'broken-interface' }), rule('plugins/*', 'stop', { fact: 'broken-interface', atLeast: 2 })];
    expect([1, 2].map((count) => levelOf(fact({ fact: 'broken-interface', count }), rules))).toEqual(['silent', 'stop']);
  });
});

describe('the floor', () => {
  it.each(['new-network', 'guard-shape', 'format-gone', 'new-decision', 'fixed-rule'] as const)('refuses a rule that puts %s below a stop, and says why', (id) => {
    const low = rule('plugins/*', 'list', { fact: id });
    expect(parseRules(rulesText([low, rule('plugins/*', 'silent')]))).toEqual({ rules: [rule('plugins/*', 'silent')], refused: [`rule 1: ${id} can never be less than a stop`] });
    expect(levelOf(fact({ fact: id }), [low])).toBe('stop');
  });
});

describe('the file', () => {
  it('reads back what was written, also words YAML would take for something else', () => {
    const rules = [rule('plugins/*', 'silent', { because: 'too small: "for me" #1' }), rule('*', 'stop', { fact: 'broken-interface', atLeast: 2, because: '@all\nof it' })];
    expect(parseRules(rulesText(rules, ['One line.\nrules: 3']))).toEqual({ rules: [rules[0], { ...rules[1], because: '@all of it' }], refused: [] });
    expect(parseRules(rulesText([]))).toEqual({ rules: [], refused: [] });
  });

  it('leaves out what it does not know and says which', () => {
    const text = 'rules:\n  - fact: new-moon\n    where: a\n    level: list\n  - fact: new-part\n    where: a\n    level: loud\n  - fact: new-part\n    level: list\n  - fact: new-part\n    where: a\n    level: list\n    since: 2026-12-24\n    at-least: many\n';
    expect(parseRules(text)).toEqual({ rules: [], refused: ['rule 1: unknown fact new-moon', 'rule 2: unknown level loud', 'rule 3: where is missing', 'rule 4: at-least must be a whole number'] });
    expect(() => parseRules('rules: [')).toThrow();
    expect(() => parseRules('rules: 3')).toThrow('list');
  });

  it('replaces an earlier word on the same place, and undo leaves what was before it', () => {
    const [first, other] = [rule('plugins/tasks', 'silent'), rule('plugins/*', 'stop')];
    const next = withRule([first, other], rule('plugins/tasks', 'list'));
    expect(next).toEqual([other, rule('plugins/tasks', 'list')]);
    expect(levelOf(fact(), withoutRule(next, rule('plugins/tasks', 'list')))).toBe('stop');
  });
});
