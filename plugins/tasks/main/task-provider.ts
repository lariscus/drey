import type { SdkTaskRecord, TaskQueryOptions } from '../../../shared/plugin-api';
import { formatDate } from '../../../shared/timestamp';
import { completedOn, hasTag, hasWords, sortTasks } from '../shared/task-query';

/** The tasks a model asked for, over Pia or MCP, in the order it asked for. */
export function queryTasks(tasks: readonly SdkTaskRecord[], options: TaskQueryOptions = {}): SdkTaskRecord[] {
  const { vaultId, text, tag, overdue, completedSince } = options;
  const status = options.status ?? (options.includeDone === true ? 'all' : 'open');
  const today = formatDate(new Date());
  const wantedTag = tag?.trim().replace(/^#/, '').toLowerCase();
  const matchesText = hasWords(text ?? '', (words) => words.toLowerCase());
  const inTime = (task: SdkTaskRecord): boolean =>
    (overdue !== true || (task.due !== null && task.due < today)) &&
    (completedSince === undefined || (completedOn(task) ?? '') >= completedSince);
  const found = tasks.filter(
    (task) =>
      (status === 'all' || task.done === (status === 'done')) &&
      (vaultId === undefined || task.vaultId === vaultId) &&
      inTime(task) &&
      (wantedTag === undefined || (wantedTag !== '' && hasTag(task, wantedTag))) &&
      matchesText(task),
  );
  return sortTasks(found, options.sort ?? 'file');
}
