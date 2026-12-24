import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { changeInTab } from '../../../shared/change-in-tab.js';
import { changeTaskIn, type TaskChange } from '../shared/task-change.js';
import type { TaskRecord } from '../shared/tasks.js';

export interface ChangeTaskPorts {
  readonly documents: Pick<DreyPluginApi['documents'], 'get' | 'setBuffer' | 'save'>;
  /** The main half's change of a note that is not open; false when it left the note alone. */
  changeClosed(task: TaskRecord, change: TaskChange): Promise<boolean>;
}

export type TaskChangeOutcome = 'changed' | 'unsaved' | 'refused';

/**
 * Changes a task where its text lives: in the open tab of the task's own
 * note (the live buffer, then a save, so unsaved edits survive), else in the
 * file. `refused`: nothing was changed, because the task could not be located,
 * its note changed underneath, or the user took the version on disk instead.
 * `unsaved`: the change is in the open tab, but the tab was not saved.
 */
export async function changeTask(ports: ChangeTaskPorts, task: TaskRecord, change: TaskChange): Promise<TaskChangeOutcome> {
  // A record of a tab without a vault carries '' as its vault.
  const tab = { vaultId: task.vaultId === '' ? null : task.vaultId };
  const open = ports.documents.get(task.path, tab);
  if (open === null || open.kind !== 'text') {
    return tab.vaultId !== null && (await ports.changeClosed(task, change)) ? 'changed' : 'refused';
  }
  const next = changeTaskIn(open.buffer, task, change);
  if (next === null) {
    return 'refused';
  }
  if (next.content === open.buffer) {
    return 'changed';
  }
  const outcome = await changeInTab(ports.documents, { path: task.path, ...tab }, open.buffer, next.content);
  return outcome === 'saved' ? 'changed' : outcome === 'unsaved' ? 'unsaved' : 'refused';
}
