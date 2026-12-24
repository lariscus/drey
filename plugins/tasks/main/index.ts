import type { OpenTabChange } from '../../../shared/change-in-tab';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { shownVaultRounds, unreadNames } from '../../../shared/shown-indexes';
import { shownVaultQueue } from '../../../shared/shown-vault';
import { unindexedVaults, unreadPlacesOf } from '../../../shared/swept-note-index';
import { TaskIndex } from './task-index';
import { changeTask } from './change-task';
import { createTaskQueryProvider } from './task-provider';
import type { TaskChange } from '../shared/task-change';
import type { TaskRecord } from '../shared/tasks';

/**
 * The Tasks plugin's main entry (ADR-0033, converted in ADR-0044,
 * per-vault since milestone 34): owns one task index per registered vault
 * and keeps them current through the save-hook and vault-change registries.
 * Since SDK 1.11 it also registers the base `TaskQueryProvider` — the
 * assistant's `tasks_list` tool and MCP `tasks_list` read (and complete)
 * through it; the grammar stays plugin-local.
 */
const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    const index = new TaskIndex(
      (request) => ctx.vault.sweepNotes(request),
      () => [ctx.appConfig.get().templates.dir, ctx.appConfig.get().templates.promptsDir],
    );

    /** Every push point: the panel re-pulls its vault / all-vaults list. */
    const announce = (): void => {
      ctx.ipc.emit('index-updated', { tasks: index.all().length });
    };

    const ports = {
      openTab: (path: string, vaultId: string) => ctx.vault.openTab(path, { vaultId }),
      writeOpenTab: (path: string, change: OpenTabChange, vaultId: string) => ctx.vault.writeOpenTab(path, change, { vaultId }),
      rewrite: (path: string, change: (text: string) => string | null, vaultId: string) =>
        ctx.vault.rewrite(path, change, { vaultId }),
      reindex: (vaultId: string, path: string, content: string) => index.reindexFile(vaultId, path, content),
      announce,
    };
    /** The active workspace's vaults a query covers. */
    const coveredIds = async (vaultId?: string): Promise<string[]> =>
      (await ctx.vault.listVaults()).filter((v) => vaultId === undefined || v.id === vaultId).map((v) => v.id);

    /** Waits for their first round; the ids of those that could not be indexed. */
    const whenIndexed = async (vaultId?: string): Promise<string[]> => {
      const ids = await coveredIds(vaultId);
      const waits = ids.some((id) => index.state(id) !== 'ready');
      const failed = await unindexedVaults(ids, (id) => index.ready(id));
      if (waits) {
        announce();
      }
      return failed;
    };
    ctx.tasks.registerTaskQuery(createTaskQueryProvider({ ...ports, all: () => index.all(), whenIndexed, unread: async (vaultId) => unreadPlacesOf(await coveredIds(vaultId), index) }));

    // The panel does not wait: it shows what there is, says so, and pulls again on `index-updated`.
    ctx.ipc.handle('index-state', async () => {
      const vaults = await ctx.vault.listVaults();
      const building = vaults.some(({ id }) => index.state(id) === 'building');
      if (building) {
        void whenIndexed();
      }
      // By vault: the panel shows them for the scope it is in.
      const unread = Object.fromEntries(
        vaults.map((vault) => [vault.id, unreadNames([vault], index, (count) => ctx.i18n.t('search.unread_more', { count }))]).filter(([, names]) => names!.length > 0),
      ) as Record<string, string[]>;
      return { building, unread };
    });

    ctx.ipc.handle('ignored-notes', async (payload) => index.ignoredAmong((payload as { notes: readonly { vaultId: string; path: string }[] }).notes));

    // The panel's change of a task in a note that is not open: whether it was made.
    ctx.ipc.handle('change', async (payload): Promise<boolean> => {
      const { task, change } = payload as { task: TaskRecord; change: TaskChange };
      try {
        await changeTask(ports, task, change);
        return true;
      } catch (error) {
        ctx.log(`task not changed: ${error instanceof Error ? error.message : String(error)}`);
        return false;
      }
    });

    // note:save -> incremental re-index of that vault's map (the
    // `templates/` exclusion lives in the index). Fires for EVERY vault —
    // the per-vault maps made the old mirror-the-active-vault guard
    // (`indexVaultId`) unnecessary.
    const inOrder = shownVaultQueue(ctx.vault, (message) => ctx.log(message, 'error'));
    ctx.save.onNoteSaved((event) => {
      inOrder(event.vaultId, () => {
        index.reindexFile(event.vaultId, event.path, event.content);
        announce();
      });
    });

    // Vault lifecycle. Scoped events (`vaultId` present) touch exactly that
    // vault's map; the registry-level round (a vault-less `refresh`, a
    // rename — content moved in or out of index scope) rebuilds every vault
    // and drops the indexes of unregistered ones.
    const rebuildAll = shownVaultRounds(ctx.vault, index, announce);

    ctx.vault.onChanged((event) => {
      const { vaultId } = event;
      if (event.kind === 'delete' && event.path !== undefined && vaultId !== undefined) {
        const gone = event.path;
        inOrder(vaultId, () => {
          index.removeFile(vaultId, gone);
          announce();
        });
        return;
      }
      if (event.kind === 'write' && event.path !== undefined && vaultId !== undefined) {
        // A raw vault write (a task changed in a closed note, an MCP write)
        // bypasses note:save -- re-read just that file.
        inOrder(vaultId, () => {
          return ctx.vault
            .read(event.path as string, { vaultId })
            .then((content) => {
              index.reindexFile(vaultId, event.path as string, content);
              // The renderer's vault:changed pull can outrun this async
              // re-read and render a stale row — the push after the
              // mutation lets it re-pull the settled state.
              announce();
            })
            .catch(() => {
              index.removeFile(vaultId, event.path as string);
              announce();
            });
        });
        return;
      }
      // A round scoped to one vault (a rename, a folder delete, a copy)
      // re-sweeps that vault alone (D-161); a vault-less round is the
      // registry's and rebuilds every vault.
      if (vaultId !== undefined) {
        inOrder(vaultId, () => {
          void index.requestRebuild(vaultId, { force: event.force === true }).then(() => announce());
        });
        return;
      }
      void rebuildAll(event.force === true);
    });

    // The renderer panel's vault / all-vaults list: every record carries
    // its `vaultId`; the panel scopes client-side (the active vault is
    // resolved there at pull time).
    ctx.ipc.handle('list', () => index.all());

    ctx.log('activated');

    // No initial build here: activation must not block on a full-vault
    // scan. The registry-level refresh round that follows activation (the
    // vault-less `refresh` above) kicks off the boot builds in the
    // background; each finished sweep pushes `index-updated` so the
    // renderer re-pulls the list.
  },
};

export default plugin;
