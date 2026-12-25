import type { ComparedTrees } from '../../packages/code-facts/src';
import type { ArchitectureFact, ArchitectureRule, ChangeLevel } from './architecture-fact';
import { isFixed } from './change-levels';

/** Low to high. */
export const LEVELS: readonly ChangeLevel[] = ['silent', 'list', 'stop'];

/** Why a rule cannot be; null = it can. */
export function ruleRefused(rule: Pick<ArchitectureRule, 'fact' | 'level'>): string | null {
  return isFixed(rule.fact) && rule.level !== 'stop' ? `${rule.fact} can never be less than a stop` : null;
}

/**
 * A changed file of the parts that takes a part away from a rule, or puts another one under it, does not only follow the
 * code: the rule would say something else from the next change on.
 */
export function underRules(compared: ComparedTrees, rules: readonly ArchitectureRule[]): ComparedTrees {
  const { renamed = [], change: { partsFollow: _follow, ...change } } = compared;
  const isKept = renamed.every(([had, has]) => rules.every(({ where }) => matches(where, had) === matches(where, has)));
  return isKept ? compared : { ...compared, change };
}

/** `*` stands for one name, `**` for any depth. */
function matches(where: string, place: string): boolean {
  const pattern = where.split(/(\*\*|\*)/).map((piece) => (piece === '**' ? '.*' : piece === '*' ? '[^/]*' : piece.replace(/[.+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${pattern.join('')}$`).test(place);
}

/** How exactly a rule names its place: the letters it spells out, and a name before a pattern. */
const exactness = ({ where, atLeast }: ArchitectureRule): readonly number[] => [where.replaceAll('*', '').length, where.includes('*') ? 0 : 1, atLeast ?? 0];

function wins(rule: ArchitectureRule, over: ArchitectureRule): boolean {
  const [a, b] = [exactness(rule), exactness(over)];
  const differs = a.findIndex((value, i) => value !== b[i]);
  return differs >= 0 ? (a[differs] ?? 0) > (b[differs] ?? 0) : rule.since >= over.since; // of one day: the later one in the file
}

/** The rule that decides a fact; null = its default stands. */
export function ruleFor(fact: ArchitectureFact, rules: readonly ArchitectureRule[]): ArchitectureRule | null {
  const fitting = rules.filter((rule) => rule.fact === fact.fact && ruleRefused(rule) === null && (rule.atLeast === undefined || (fact.count ?? 0) >= rule.atLeast) && [fact.part, fact.region].some((place) => matches(rule.where, place)));
  return fitting.reduce<ArchitectureRule | null>((best, rule) => (best === null || wins(rule, best) ? rule : best), null);
}

export const levelOf = (fact: ArchitectureFact, rules: readonly ArchitectureRule[]): ChangeLevel => ruleFor(fact, rules)?.level ?? fact.level;

/** The higher of two levels. */
export const higher = (a: ChangeLevel, b: ChangeLevel): ChangeLevel => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b);

/** The level one step further; null = there is none. */
export function stepFrom(level: ChangeLevel, wish: 'less' | 'more'): ChangeLevel | null {
  return LEVELS[LEVELS.indexOf(level) + (wish === 'less' ? -1 : 1)] ?? null;
}

/** The rules with this one instead of an earlier word on the same fact and place. */
export function withRule(rules: readonly ArchitectureRule[], rule: ArchitectureRule): ArchitectureRule[] {
  return [...rules.filter((one) => !(one.fact === rule.fact && one.where === rule.where && one.atLeast === rule.atLeast)), rule];
}

export function withoutRule(rules: readonly ArchitectureRule[], rule: ArchitectureRule): ArchitectureRule[] {
  return rules.filter((one) => !(one.fact === rule.fact && one.where === rule.where && one.atLeast === rule.atLeast));
}
