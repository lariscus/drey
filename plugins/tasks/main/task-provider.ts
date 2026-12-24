/**
 * The base `TaskQueryProvider` (SDK 1.11) over the plugin's task index —
 * what the assistant's `tasks_list` tool and MCP `tasks_list` read, and
 * what completes a task line. Extracted from `activate()` so the unit
 * suite can drive it with an in-memory vault.
 *
 * The grammar stays plugin-local: a completed task goes through
 * `changeTask`, the change the panel uses for a closed note — a consumer
 * never edits task lines itself.
 */
import type {
  SdkTaskRecord,
  TaskQueryOptions,
  TaskQueryProvider,
  UnreadPlace,
} from '../../../shared/plugin-api';
import { changeTask, type ChangeTaskPorts } from './change-task.js';
import {
  sortTaskRecords,
  taskMatchesFilter,
  todayIso,
  type TaskRecord,
} from '../shared/tasks.js';

export interface TaskProviderPorts extends ChangeTaskPorts {
  /** Every indexed task across all vaults. */
  all(): readonly TaskRecord[];
  /** Waits for the first index round of one vault or every vault; the ids that could not be indexed. */
  whenIndexed?(vaultId?: string): Promise<readonly string[]>;
  /** The folders and notes the index misses. */
  unread?(vaultId?: string): Promise<readonly UnreadPlace[]>;
}

export function createTaskQueryProvider(ports: TaskProviderPorts): TaskQueryProvider {
  return {
    whenIndexed: async (vaultId?: string) => (await ports.whenIndexed?.(vaultId)) ?? [],
    unread: async (vaultId?: string) => (await ports.unread?.(vaultId)) ?? [],
    async query(opts?: TaskQueryOptions): Promise<readonly SdkTaskRecord[]> {
      // Filter + order live HERE, at the data owner (57c): the assistant
      // block, the model's tool result and MCP see the same deterministic
      // view semantics the Tasks panel's fields implement.
      const today = todayIso();
      const status = opts?.status ?? (opts?.includeDone === true ? 'all' : 'open');
      const filtered = ports
        .all()
        .filter(
          (task) =>
            (status === 'all' || task.done === (status === 'done')) &&
            (opts?.vaultId === undefined || task.vaultId === opts.vaultId) &&
            taskMatchesFilter(
              task,
              {
                text: opts?.text,
                tag: opts?.tag,
                overdue: opts?.overdue,
                completedSince: opts?.completedSince,
              },
              today,
            ),
        );
      return sortTaskRecords(filtered, opts?.sort ?? 'file');
    },
    async setDone(task: SdkTaskRecord, done: boolean): Promise<SdkTaskRecord> {
      const updated = await changeTask(ports, task as TaskRecord, { kind: 'done', done });
      return { ...updated, done };
    },
  };
}
