import { dueState, todayIso, type TaskRecord } from '../shared/tasks.js';

export type DueGroupId = 'overdue' | 'today' | 'later' | 'none';

export interface DueGroup {
  readonly id: DueGroupId;
  readonly tasks: TaskRecord[];
}

/** The groups of the order by due date, the empty ones left out. */
export function groupByDue(tasks: readonly TaskRecord[], today: string = todayIso()): DueGroup[] {
  const groups: Record<DueGroupId, TaskRecord[]> = { overdue: [], today: [], later: [], none: [] };
  for (const task of tasks) {
    const state = task.due === null ? 'none' : dueState(task.due, today);
    groups[state === 'future' ? 'later' : state].push(task);
  }
  return (['overdue', 'today', 'later', 'none'] as const).filter((id) => groups[id].length > 0).map((id) => ({ id, tasks: groups[id] }));
}

export interface NoteGroup {
  readonly key: string;
  readonly vaultId: string;
  readonly path: string;
  readonly name: string;
  readonly folder: string;
  readonly tasks: TaskRecord[];
}

/** One group per note, in the order of the list. */
export function groupByNote(tasks: readonly TaskRecord[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>();
  for (const task of tasks) {
    const { path, vaultId } = task;
    const key = `${vaultId} ${path}`;
    const cut = path.lastIndexOf('/');
    const group = groups.get(key) ?? { key, vaultId, path, name: path.slice(cut + 1), folder: path.slice(0, Math.max(0, cut)), tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  return [...groups.values()];
}
