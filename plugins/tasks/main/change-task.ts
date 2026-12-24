import type { OpenTabChange, OpenTabOutcome } from '../../../shared/change-in-tab';
import type { NoteRewriteResult } from '../../../shared/plugin-api';
import { changeTaskIn, type TaskChange } from '../shared/task-change';
import { scanTasks, type TaskRecord } from '../shared/tasks';

export interface ChangeTaskPorts {
  /** `ctx.vault.openTab`: the text of the note's open tab, null when it is not open. */
  openTab(path: string, vaultId: string): Promise<{ readonly content: string } | null>;
  /** `ctx.vault.writeOpenTab`: the change of the text `openTab` answered. */
  writeOpenTab(path: string, change: OpenTabChange, vaultId: string): Promise<OpenTabOutcome>;
  /** `ctx.vault.rewrite`: checked against the state the text was read in. */
  rewrite(path: string, change: (text: string) => string | null, vaultId: string): Promise<NoteRewriteResult>;
  reindex(vaultId: string, path: string, content: string): void;
  /** The index-updated push (the panel re-pulls). */
  announce(): void;
}

/** The record of a changed line in the changed text. */
function recordAt(path: string, content: string, line: number, vaultId: string): TaskRecord | undefined {
  return scanTasks(path, content, vaultId).find((candidate) => candidate.line === line);
}

function notLocated(path: string): Error {
  return new Error(`The task could not be located in ${path} (moved or gone).`);
}

function changedMeanwhile(path: string): Error {
  return new Error(`${path} changed at the same moment; the task was left as it is.`);
}

/** The change of a note that is open: made in its tab, so the text unsaved there stays. Null: the tab holds another text by now. */
async function changeInTab(ports: ChangeTaskPorts, task: TaskRecord, change: TaskChange, text: string): Promise<TaskRecord | null> {
  const { path, vaultId } = task;
  const next = changeTaskIn(text, task, change);
  if (next === null) {
    throw notLocated(path);
  }
  if (next.content === text) {
    return recordAt(path, text, next.line, vaultId) ?? task;
  }
  const outcome = await ports.writeOpenTab(path, { before: text, after: next.content }, vaultId);
  switch (outcome) {
    case 'refused':
      return null;
    case 'undone':
      throw new Error(`${path} was open and the version on disk was kept instead of the change; the task is not changed.`);
    case 'unanswered':
      throw new Error(`The change of the task in ${path} is not confirmed: the note is open, and its tab may hold the change. Look at the note before you try again.`);
    case 'saved':
      ports.reindex(vaultId, path, next.content);
      ports.announce();
      break;
    case 'unsaved': // The file is as it was: the save of the tab brings the index up to date.
      break;
  }
  return recordAt(path, next.content, next.line, vaultId) ?? task;
}

/**
 * Changes a task in its note (in the open tab, else in the file) and answers the record as it stands there now.
 * Rejects when the task cannot be located, when the note keeps changing underneath (one more try from its new text),
 * and when an open tab does not hold the change after its save or does not say so.
 */
export async function changeTask(ports: ChangeTaskPorts, task: TaskRecord, change: TaskChange): Promise<TaskRecord> {
  const { path, vaultId } = task;
  for (let attempt = 0; attempt < 2; attempt++) {
    const open = await ports.openTab(path, vaultId);
    if (open === null) {
      return changeInFile(ports, task, change);
    }
    const changed = await changeInTab(ports, task, change, open.content);
    if (changed !== null) {
      return changed;
    }
  }
  throw changedMeanwhile(path);
}

async function changeInFile(ports: ChangeTaskPorts, task: TaskRecord, change: TaskChange): Promise<TaskRecord> {
  const { path, vaultId } = task;
  let updated: TaskRecord | undefined;
  let located = false;
  const result = await ports.rewrite(
    path,
    (text) => {
      const next = changeTaskIn(text, task, change);
      located = next !== null;
      if (next === null) {
        return null;
      }
      updated = recordAt(path, next.content, next.line, vaultId);
      return next.content;
    },
    vaultId,
  );
  if (!located) {
    throw notLocated(path);
  }
  if (result.kind === 'conflict') {
    throw changedMeanwhile(path);
  }
  if (result.kind === 'written') {
    // The announced write re-indexes asynchronously: record the new state
    // directly, so a query right after the change is correct.
    ports.reindex(vaultId, path, result.content);
    ports.announce();
  }
  return updated ?? task;
}
