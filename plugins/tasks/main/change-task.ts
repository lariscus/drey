import type { MainPluginContext } from '../../../shared/plugin-api';
import type { TaskChange } from '../shared/task-line';
import { changeTaskIn, scanTasks, type TaskRecord } from '../shared/tasks';

/**
 * Changes a task where its text lives, so what is unsaved in an open tab stays: in the tab, else in the file. Answers
 * the task as it stands there now, and rejects where that is not certain. `written` is told the file's new text.
 */
export async function changeTask(
  vault: MainPluginContext['vault'],
  task: TaskRecord,
  change: TaskChange,
  written: (content: string) => void,
): Promise<TaskRecord> {
  const { path, vaultId } = task;
  let changed = task;
  const apply = (text: string): string => {
    const next = changeTaskIn(text, task, change);
    if (next === null) {
      throw new Error(`The task could not be located in ${path} (moved or gone).`);
    }
    changed = scanTasks(path, next.content, vaultId).find(({ line }) => line === next.line) ?? task;
    return next.content;
  };
  // A tab that holds another text by now refuses: one more try from that text.
  for (let attempt = 0; attempt < 2; attempt++) {
    const open = await vault.openTab(path, { vaultId });
    if (open === null) {
      const result = await vault.rewrite(path, apply, { vaultId });
      if (result.kind === 'conflict') {
        break;
      }
      if (result.kind === 'written') {
        written(result.content);
      }
      return changed;
    }
    const after = apply(open.content);
    const outcome =
      after === open.content ? 'unsaved' : await vault.writeOpenTab(path, { before: open.content, after }, { vaultId });
    if (outcome === 'undone') {
      throw new Error(
        `${path} was open and the version on disk was kept instead of the change; the task is not changed.`,
      );
    }
    if (outcome === 'unanswered') {
      throw new Error(
        `The change of the task in ${path} is not confirmed: the note is open, and its tab may hold the change. Look at the note before you try again.`,
      );
    }
    if (outcome === 'saved') {
      written(after);
    }
    if (outcome !== 'refused') {
      return changed;
    }
  }
  throw new Error(`${path} changed at the same moment; the task was left as it is.`);
}
