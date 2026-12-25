import type { ComparedTrees } from '../../../packages/code-facts/src';
import { architectureFacts, levelOf, underRules, type ArchitectureRule } from '../../architecture-levels';
import type { BuiltChange, BuiltItem } from './built-change';
import { PlannedFacts } from './built-facts';
import { BuiltNames } from './built-names';
import { BuiltPlan } from './built-plan';
import { FactWords } from './fact-words';
import { PlanSentences } from './plan-sentences';
import type { CodeFacts } from '../code-facts';
import { isRefused } from '../findings';
import type { PlannedChange } from '../planned-change';

export interface WeighedBy {
  /** The facts of the commit the change began at: they tell what was there before. */
  readonly base: CodeFacts;
  /** The owner's rules over the levels. */
  readonly rules: readonly ArchitectureRule[];
  /** The components the architecture pages name: `namedComponents`, over the pages before the change and after it. */
  readonly named: ReadonlySet<string>;
  /** The whole text that was confirmed, where the planned change is only a chapter of it: what it names anywhere is mentioned. */
  readonly planText?: string;
}

/**
 * Compares what was built with the plan that was confirmed. `plan` is null when there is none, `compared` and `head` are
 * what the reader of code says of the change and of its last commit. Page texts are not compared.
 *
 * A plan that cannot be read, or that says it fits, speaks of nothing: then every stop is not planned. A plan of a change
 * that agrees was built: an empty change proves none of its lines.
 */
export function compareBuilt(plan: PlannedChange | null, compared: ComparedTrees, head: CodeFacts, { base, rules, named, planText = '' }: WeighedBy): BuiltChange {
  const usable = plan !== null && plan.verdict === 'changes' && !isRefused(plan.findings) ? plan : null;
  const names = usable === null ? null : new BuiltNames(usable, compared, base, head);
  const planned = usable === null || names === null ? null : new PlannedFacts(usable, compared, names);
  const lines = usable === null || names === null ? [] : new BuiltPlan(usable, compared, names).items();
  const words = new FactWords(compared, head, usable === null ? null : new PlanSentences(usable, planText));
  const facts = architectureFacts(underRules(compared, rules), named)
    .flatMap((fact) => (planned === null ? fact : (planned.unplanned(fact) ?? [])))
    .map((fact) => ({ fact, level: levelOf(fact, rules) }))
    .filter(({ level }) => level !== 'silent')
    .map(({ fact, level }) => words.itemOf(fact, level));
  const items = [...lines, ...facts.filter(({ level }) => level === 'stop'), ...facts.filter(({ level }) => level !== 'stop')];
  const unread = unreadIn(compared);
  return { verdict: verdictOf(items, unread, plan !== null && (isRefused(plan.findings) || (usable !== null && lines.length === 0))), items, unread };
}

function verdictOf(items: readonly BuiltItem[], unread: readonly string[], isPlanOpen: boolean): BuiltChange['verdict'] {
  if (items.some(({ standing, level }) => standing === 'missing' || (standing === 'not_planned' && level === 'stop'))) {
    return 'differs';
  }
  return isPlanOpen || unread.length > 0 || items.some(({ standing }) => standing === 'not_proven') ? 'not_proven' : 'agrees';
}

/** Names of files that did not change were unreadable before and hide nothing of the change. The import gaps are new ones. */
function unreadIn({ change: { files, unread } }: ComparedTrees): readonly string[] {
  return [...unread.files, ...unread.imports.map(({ file, name }) => `${file} > ${name}`), ...unread.names.filter((entry) => files.some((file) => entry.startsWith(`${file}::`)))];
}
