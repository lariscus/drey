import type { TopicState } from '../../../shared/ipc-api';
import type { SdkTaskRecord } from '../../../shared/plugin-api';

/** A task on the page. It keeps its place when it is done, until the page is read again. */
export interface ShownTask {
  readonly task: SdkTaskRecord;
  readonly done: boolean;
  /** He ticked it here: what the index says of it later may be older. */
  readonly own: boolean;
  readonly busy: boolean;
}

export const noteKeyOf = ({ vaultId, path }: { readonly vaultId: string; readonly path: string }): string => `${vaultId}::${path}`;
const taskKey = (task: SdkTaskRecord): string => `${noteKeyOf(task)}::${task.kind}::${task.text}`;

export function shownTasks(tasks: readonly SdkTaskRecord[] | null): readonly ShownTask[] {
  return (tasks ?? []).map((task) => ({ task, done: false, own: false, busy: false }));
}

/** The tasks just read, and between them, each in its place, those that stood there done `before`. */
export function withDone(read: readonly ShownTask[], before: readonly ShownTask[]): readonly ShownTask[] {
  const rows = [...read];
  before.forEach((row, at) => {
    if (row.done && !read.some(({ task }) => taskKey(task) === taskKey(row.task))) {
      rows.splice(at, 0, row);
    }
  });
  return rows;
}

/** The same tasks with what was ticked or reopened elsewhere since; a note that says something else now is left to a new reading. */
export function followed(shown: readonly ShownTask[], before: TopicState, now: TopicState): readonly ShownTask[] {
  const open = new Set((now.tasks ?? []).map(taskKey));
  return shown.map((row) => {
    const key = noteKeyOf(row.task);
    const isSameText = before.marks[key] !== undefined && before.marks[key] === now.marks[key];
    return row.own || row.busy || now.tasks === null || !isSameText ? row : { ...row, done: !open.has(taskKey(row.task)) };
  });
}

/** Whether the notes say something the page does not show. A tick alone is none: `followed` shows it in its place. */
export function isOutdated(shown: readonly ShownTask[], before: TopicState, now: TopicState): boolean {
  const notes = new Set([...Object.keys(before.marks), ...Object.keys(now.marks)]);
  if ([...notes].some((note) => before.marks[note] !== now.marks[note]) || (before.tasks === null) !== (now.tasks === null)) {
    return true;
  }
  const here = new Set(shown.map(({ task }) => taskKey(task)));
  return (now.tasks ?? []).some((task) => !here.has(taskKey(task)));
}
