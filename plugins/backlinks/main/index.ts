import { linkReach } from '../../../shared/front-vaults';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import { shownVaultRounds, unreadNames } from '../../../shared/shown-indexes';
import { shownVaultQueue } from '../../../shared/shown-vault';
import { unindexedVaults } from '../../../shared/swept-note-index';
import { BacklinkIndex } from './backlink-index';

/**
 * The Backlinks plugin's main entry (milestone 54, req-39): one outlink
 * index per registered vault, fed through the save-hook and vault-change
 * registries exactly like the tags/tasks indexes, and one backend method
 * the dock panel queries for the focused note's backlink rows. Resolution
 * is the editor's own (`resolveNoteTarget`, `shared/wikilinks.ts`) — same-vault
 * and `.md`-only, plus the opt-in cross-vault fallback (E13-4)
 * (`sweepNotes`, the round it shares with the tag index).
 */

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    const index = new BacklinkIndex((request) => ctx.vault.sweepNotes(request));

    const activeVaultId = async (): Promise<string | null> => {
      const vaults = await ctx.vault.listVaults();
      return vaults.find((v) => v.active)?.id ?? null;
    };

    /** The panel re-queries on this push after every index mutation. */
    const changed = (): void => {
      ctx.ipc.emit('links-updated', {});
    };

    // note:save -> incremental re-index of that vault's map.
    const inOrder = shownVaultQueue(ctx.vault, (message) => ctx.log(message, 'error'));
    ctx.save.onNoteSaved((event) => {
      inOrder(event.vaultId, () => {
        index.reindexFile(event.vaultId, event.path, event.content);
        changed();
      });
    });

    // Vault lifecycle: scoped delete/write events touch one file; a scoped
    // refresh or rename re-sweeps its vault; a vault-less round (registry
    // changes) rebuilds all vaults and drops the ones no longer registered.
    const rebuildAll = shownVaultRounds(ctx.vault, index, changed);

    ctx.vault.onChanged((event) => {
      const { vaultId } = event;
      if (event.kind === 'delete' && event.path !== undefined && vaultId !== undefined) {
        const gone = event.path;
        inOrder(vaultId, () => {
          index.removeFile(vaultId, gone);
          changed();
        });
        return;
      }
      if (event.kind === 'write' && event.path !== undefined && vaultId !== undefined) {
        inOrder(vaultId, () => {
          return ctx.vault
            .read(event.path as string, { vaultId })
            .then((content) => {
              index.reindexFile(vaultId, event.path as string, content);
              changed();
            })
            .catch(() => {
              index.removeFile(vaultId, event.path as string);
              changed();
            });
        });
        return;
      }
      // A round scoped to one vault (a rename, a folder delete, a copy)
      // re-sweeps that vault alone (D-161); a vault-less round is the
      // registry's and rebuilds every vault.
      if (vaultId !== undefined) {
        inOrder(vaultId, () => {
          void index.requestRebuild(vaultId, { force: event.force === true }).then(() => changed());
        });
        return;
      }
      void rebuildAll(event.force === true);
    });

    // The panel's one query: the backlink rows of one note (its own vault;
    // `vaultId` defaults to the active one, resolved at call time).
    ctx.ipc.handle('backlinks', async (payload) => {
      const request = (payload ?? {}) as { path?: unknown; vaultId?: unknown };
      const path = typeof request.path === 'string' ? request.path : '';
      if (path === '') {
        return { ok: false as const, error: 'No note path given.' };
      }
      const vaultId =
        typeof request.vaultId === 'string' && request.vaultId !== ''
          ? request.vaultId
          : await activeVaultId();
      if (vaultId === null) {
        return { rows: [] };
      }
      // Link fallback (E13-4): links of vaults that look in this one too, which
      // match nothing at home, count here when they land on this note. Order: the
      // active vault, then the registry order (ADR-0051).
      const vaults = await ctx.vault.listVaults();
      const optedIn = ctx.appConfig.get().vault.linkFallbackVaults;
      const reach = (id: string): readonly string[] => linkReach(id, vaults, optedIn);
      const counts = (id: string): boolean => id === vaultId || reach(id).includes(vaultId);
      const order = [...vaults].sort((a, b) => Number(b.active) - Number(a.active)).map((v) => v.id);
      // Before the first round the rows are not all there: the panel says so and
      // asks again on the push that follows the round.
      const building = order.filter((id) => counts(id) && index.state(id) === 'building');
      if (building.length > 0) {
        void unindexedVaults(building, (id) => index.ready(id)).then(changed);
      }
      const rows = index.backlinksFor(vaultId, path, { order, reach });
      // What could not be read has no rows to give: it is named, not counted as empty.
      const asked = vaults.filter((v) => counts(v.id));
      const unread = unreadNames(asked, index, (count) => ctx.i18n.t('search.unread_more', { count }));
      return { rows, ...(building.length > 0 && { building: true }), ...(unread.length > 0 && { unread }) };
    });

    ctx.log('activated');

    // No initial build here: activation must not block on a full-vault
    // scan. The registry-level refresh round that follows activation kicks
    // off the boot sweeps; each finished sweep pushes `links-updated` so
    // the panel re-queries.
  },
};

export default plugin;
