/** Which tasks a question or the panel's filter selects, and in which order: the same for the owner and for a model. */
import type { SdkTaskRecord, TaskQuerySort } from '../../../shared/plugin-api';
import { tagSetMatches } from '../../../shared/section-search/match.js';

const compare = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The day a task was done: as written on its line, else the first date in its note's name (a daily or a meeting note).
 */
export const completedOn = ({ completed, path }: SdkTaskRecord): string | null =>
  completed ?? /\d{4}-\d{2}-\d{2}/.exec(path.slice(path.lastIndexOf('/') + 1))?.[0] ?? null;

/** Tasks without a date come last. */
const byDue = (a: SdkTaskRecord, b: SdkTaskRecord): number => compare(a.due ?? '~', b.due ?? '~');
const byTime = (a: SdkTaskRecord, b: SdkTaskRecord): number => compare(a.remind ?? '~', b.remind ?? '~');
const LEVELS: readonly SdkTaskRecord['priority'][] = ['highest', 'high', null, 'low'];
const byPriority = (a: SdkTaskRecord, b: SdkTaskRecord): number =>
  LEVELS.indexOf(a.priority) - LEVELS.indexOf(b.priority);

const ORDERS: Readonly<Record<TaskQuerySort, (a: SdkTaskRecord, b: SdkTaskRecord) => number>> = {
  file: () => 0,
  due: (a, b) => byDue(a, b) || byTime(a, b),
  priority: byPriority,
  importance: (a, b) => byDue(a, b) || byPriority(a, b) || byTime(a, b),
  completed: (a, b) => compare(completedOn(b) ?? '', completedOn(a) ?? ''),
};

/** A sorted copy; what the order leaves equal stands by path, vault (two may hold one path) and line. */
export const sortTasks = <T extends SdkTaskRecord>(tasks: readonly T[], sort: TaskQuerySort): T[] =>
  [...tasks].sort(
    (a, b) =>
      ORDERS[sort](a, b) || a.path.localeCompare(b.path) || a.vaultId.localeCompare(b.vaultId) || a.line - b.line,
  );

/** Whether the task's section carries the tag, or one below it. */
export const hasTag = (task: SdkTaskRecord, tag: string): boolean => tagSetMatches(new Set(task.tags), tag);

/** Whether every word stands in a task's text or heading; `fold` makes equal what counts as equal. */
export function hasWords(words: string, fold: (text: string) => string): (task: SdkTaskRecord) => boolean {
  const wanted = fold(words)
    .split(/\s+/)
    .filter((word) => word !== '');
  return ({ text, heading }) => {
    const hay = wanted.length === 0 ? '' : fold(`${text}\n${heading ?? ''}`);
    return wanted.every((word) => hay.includes(word));
  };
}
