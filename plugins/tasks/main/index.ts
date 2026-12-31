import type { MainPluginContext, MainPluginModule, SdkTaskRecord } from '../../../shared/plugin-api';
import { rereadNote, shownVaultRounds, unreadNames } from '../../../shared/shown-indexes';
import { shownVaultQueue } from '../../../shared/shown-vault';
import { unindexedVaults, unreadPlacesOf } from '../../../shared/swept-note-index';
import type { TaskChange } from '../shared/task-line';
import type { TaskRecord } from '../shared/tasks';
import { changeTask } from './change-task';
import { TaskIndex } from './task-index';
import { queryTasks } from './task-provider';
import { tasksGuide } from './tasks-guide';

/**
 * The main half: the index of all tasks, kept current, and what the panel and a model read from it and change in a
 * closed note.
 */
const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    const index = new TaskIndex(ctx);
    /** The panel reads its list again. */
    const announce = (): void => ctx.ipc.emit('index-updated', { tasks: index.all().length });

    const vaultIds = async (only?: string): Promise<string[]> =>
      (await ctx.vault.listVaults()).map(({ id }) => id).filter((id) => only === undefined || id === only);

    /** Waits for the first round; the ids of the vaults that could not be indexed. */
    const whenIndexed = async (vaultId?: string): Promise<string[]> => {
      const ids = await vaultIds(vaultId);
      const waits = ids.some((id) => index.state(id) !== 'ready');
      const failed = await unindexedVaults(ids, (id) => index.ready(id));
      if (waits) {
        announce();
      }
      return failed;
    };

    // The index learns the new text at once, so a question right after the change is answered from it.
    const change = (task: TaskRecord, how: TaskChange): Promise<TaskRecord> =>
      changeTask(ctx.vault, task, how, (content) => {
        index.reindexFile(task.vaultId, task.path, content);
        announce();
      });

    ctx.tasks.registerTaskQuery({
      whenIndexed,
      unread: async (vaultId) => unreadPlacesOf(await vaultIds(vaultId), index),
      query: async (options) => queryTasks(index.all(), options),
      setDone: async (task: SdkTaskRecord, done) => ({ ...(await change(task, { kind: 'done', done })), done }),
    });
    ctx.guides.register(tasksGuide);

    ctx.ipc.handle('list', () => index.all());
    // The panel does not wait: it shows what there is, says so, and pulls again on `index-updated`.
    ctx.ipc.handle('index-state', async () => {
      const vaults = await ctx.vault.listVaults();
      const building = vaults.some(({ id }) => index.state(id) === 'building');
      if (building) {
        void whenIndexed();
      }
      const names = vaults.map(
        (vault) =>
          [vault.id, unreadNames([vault], index, (count) => ctx.i18n.t('search.unread_more', { count }))] as const,
      );
      return { building, unread: Object.fromEntries(names.filter(([, unread]) => unread.length > 0)) };
    });
    ctx.ipc.handle('ignored-notes', async (payload) =>
      index.ignoredAmong((payload as { notes: readonly { vaultId: string; path: string }[] }).notes),
    );
    // The panel's change of a task in a note that is not open: whether it was made.
    ctx.ipc.handle('change', async (payload): Promise<boolean> => {
      const { task, change: how } = payload as { task: TaskRecord; change: TaskChange };
      try {
        await change(task, how);
        return true;
      } catch (error) {
        ctx.log(`task not changed: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      }
    });

    keepCurrent(ctx, index, announce);
    // No first round here: a scan of all notes must not hold up the start. The `refresh` that follows it begins one.
    ctx.log('activated');
  },
};

/** Saves, writes and deletes touch one note, a round of one vault that vault, and any other round all of them. */
function keepCurrent(ctx: MainPluginContext, index: TaskIndex, announce: () => void): void {
  const inOrder = shownVaultQueue(ctx.vault, (message) => ctx.log(message, 'error'));
  const rebuildAll = shownVaultRounds(ctx.vault, index, announce);
  ctx.save.onNoteSaved(({ vaultId, path, content }) =>
    inOrder(vaultId, () => {
      index.reindexFile(vaultId, path, content);
      announce();
    }),
  );
  ctx.vault.onChanged(({ kind, vaultId, path, force }) => {
    if (vaultId === undefined) {
      void rebuildAll(force === true);
    } else if (kind === 'delete' && path !== undefined) {
      inOrder(vaultId, () => {
        index.removeFile(vaultId, path);
        announce();
      });
    } else if (kind === 'write' && path !== undefined) {
      inOrder(vaultId, () => rereadNote(ctx.vault, index, { vaultId, path }).then(announce));
    } else {
      // Not waited for: what comes after a round need not wait until it read the whole vault.
      inOrder(vaultId, () => void index.requestRebuild(vaultId, { force: force === true }).then(announce));
    }
  });
}

export default plugin;
