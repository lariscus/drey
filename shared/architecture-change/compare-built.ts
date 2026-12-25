import type { ComparedTrees } from '../../packages/code-facts/src';
import { architectureFacts, levelOf, type ArchitectureFact, type ArchitectureRule, type ChangeLevel } from '../architecture-levels';
import type { BuiltChange, BuiltItem } from './built-change';
import { PlannedFacts } from './built-facts';
import { BuiltNames } from './built-names';
import { BuiltPlan } from './built-plan';
import type { CodeFacts } from './code-facts';
import { isRefused } from './findings';
import type { PlannedChange } from './planned-change';

export interface WeighedBy {
  /** The facts of the commit the change began at: they tell what was there before. */
  readonly base: CodeFacts;
  /** The owner's rules over the levels. */
  readonly rules: readonly ArchitectureRule[];
  /** The components the architecture pages name: `namedComponents`, over the pages before the change and after it. */
  readonly named: ReadonlySet<string>;
}

/**
 * Compares what was built with the plan that was confirmed. `plan` is null when there is none, `compared` and `head` are
 * what the reader of code says of the change and of its last commit. Page texts are not compared.
 *
 * A plan that cannot be read, or that says it fits, speaks of nothing: then every stop is not planned. A plan of a change
 * that agrees was built: an empty change proves none of its lines.
 */
export function compareBuilt(plan: PlannedChange | null, compared: ComparedTrees, head: CodeFacts, { base, rules, named }: WeighedBy): BuiltChange {
  const usable = plan !== null && plan.verdict === 'changes' && !isRefused(plan.findings) ? plan : null;
  const names = usable === null ? null : new BuiltNames(usable, compared, base, head);
  const planned = usable === null || names === null ? null : new PlannedFacts(usable, compared, names);
  const lines = usable === null || names === null ? [] : new BuiltPlan(usable, compared, names).items();
  const facts = architectureFacts(compared, named)
    .flatMap((fact) => (planned === null ? fact : (planned.unplanned(fact) ?? [])))
    .map((fact) => ({ fact, level: levelOf(fact, rules) }))
    .filter(({ level }) => level !== 'silent')
    .map(({ fact, level }) => notPlanned(fact, level));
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

const notPlanned = ({ fact, name, file, region, detail }: ArchitectureFact, level: ChangeLevel): BuiltItem => ({
  kind: fact, level, name, place: file ?? (region === '' ? detail : region), planned: '', standing: 'not_planned', seen: file === detail ? '' : detail, line: 0,
});

/** The gaps of files that did not change were there before and hide nothing of the change. */
function unreadIn({ change: { files, unread } }: ComparedTrees): readonly string[] {
  const changed = new Set(files);
  const isOfChange = (entry: string, end: string): boolean => changed.has(entry.slice(0, Math.max(0, entry.indexOf(end))));
  return [...unread.files, ...unread.imports.filter((entry) => isOfChange(entry, ' > ')), ...unread.names.filter((entry) => isOfChange(entry, '::'))];
}
