/**
 * The assistant's side of the `tasks_list` tool (SDK 1.11): the tool
 * itself — description and runner — is shared with the vault MCP server
 * (`shared/tasks-list-tool.ts`, ADR-0071). Here live the parts only the
 * assistant has: running a call for the chat, and bringing the rows of a
 * persisted result up to the index of now.
 */
import type { SdkTaskRecord, TaskQueryProvider } from '../../../shared/plugin-api';
import {
  TASKS_LIST_SPEC,
  TASKS_LIST_TOOL_NAME,
  runTasksList,
  type TasksListRun,
} from '../../../shared/tasks-list-tool';

export { TASKS_LIST_SPEC, TASKS_LIST_TOOL_NAME };
// Review round 3 of milestone 937 (H1): one gate of the task list for every caller.
export { gatedTasks } from '../../../shared/vault-tools/tasks-gate';

/** Runs one `tasks_list` call against the registered provider; text result for the model. */
export async function runTasksListTool(
  provider: TaskQueryProvider,
  argsJson: string,
  run?: TasksListRun,
): Promise<string> {
  let args: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      args = parsed as Record<string, unknown>;
    }
  } catch {
    return 'Error: Could not parse the arguments of tasks_list — send one JSON object.';
  }
  return runTasksList(provider, args, run);
}

/**
 * Matches persisted fence records against the CURRENT index (hydrated at
 * render time — a fence row's done/due can be stale the moment the note
 * changed after the answer). Identity: same vault + path, then the exact
 * line, else the same text+kind (the line may have shifted); ambiguous
 * twins keep the persisted row as-is.
 */
export function hydrateTaskRecords(
  persisted: readonly SdkTaskRecord[],
  current: readonly SdkTaskRecord[],
): SdkTaskRecord[] {
  const byFile = new Map<string, SdkTaskRecord[]>();
  for (const record of current) {
    const key = `${record.vaultId}::${record.path}`;
    byFile.set(key, [...(byFile.get(key) ?? []), record]);
  }
  return persisted.map((record) => {
    const candidates = byFile.get(`${record.vaultId}::${record.path}`) ?? [];
    const exact = candidates.find((c) => c.line === record.line);
    if (exact !== undefined) {
      return exact;
    }
    const sameText = candidates.filter((c) => c.text === record.text && c.kind === record.kind);
    return sameText.length === 1 ? sameText[0] : record;
  });
}
