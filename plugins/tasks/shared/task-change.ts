import {
  resolveTaskLine,
  setDoneOnLine,
  setDueOnLine,
  setPriorityOnLine,
  type TaskPriority,
  type TaskRecord,
} from './tasks.js';

/** One change of a task line, as both halves of the plugin name it. */
export type TaskChange =
  | { readonly kind: 'done'; readonly done: boolean }
  | { readonly kind: 'due'; readonly due: string | null }
  | { readonly kind: 'priority'; readonly priority: TaskPriority | null };

/**
 * `content` (LF) with `change` on the line that still carries `task`, or null
 * when no line can be told to be it. Every route that changes a task goes
 * through here, so a stale line number never decides alone.
 */
export function changeTaskIn(
  content: string,
  task: TaskRecord,
  change: TaskChange,
): { readonly line: number; readonly content: string } | null {
  const line = resolveTaskLine(content, task);
  return line === null ? null : { line, content: applyToLine(content, line, change) };
}

function applyToLine(content: string, line: number, change: TaskChange): string {
  switch (change.kind) {
    case 'done':
      return setDoneOnLine(content, line, change.done);
    case 'due':
      return setDueOnLine(content, line, change.due);
    case 'priority':
      return setPriorityOnLine(content, line, change.priority);
  }
}
