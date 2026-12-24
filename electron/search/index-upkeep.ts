import type { MainPluginContext } from '../../shared/plugin-api';
import { shownVaultRounds } from '../../shared/shown-indexes';
import { shownVaultQueue } from '../../shared/shown-vault';
import type { SectionIndex } from './section-index';

/**
 * Keeps the section index current: a save re-indexes its note, a change of a file re-reads or drops it, a round over one
 * folder sweeps that folder, and a round over the registry sweeps them all and drops what is no longer open.
 * `announce` follows every change, so that whoever read an older state pulls again.
 */
export function keepIndexCurrent(ctx: Pick<MainPluginContext, 'vault' | 'save' | 'log'>, index: SectionIndex, announce: () => void): void {
  const inOrder = shownVaultQueue(ctx.vault, (message) => ctx.log(message, 'error'));
  const rebuildAll = shownVaultRounds(ctx.vault, index, announce);
  const drop = (vaultId: string, path: string): void => {
    index.removeFile(vaultId, path);
    announce();
  };
  const reread = async (vaultId: string, path: string): Promise<void> => {
    try {
      index.reindexFile(vaultId, path, await ctx.vault.read(path, { vaultId }));
      announce();
    } catch {
      drop(vaultId, path);
    }
  };

  ctx.save.onNoteSaved(({ vaultId, path, content }) => {
    inOrder(vaultId, () => {
      index.reindexFile(vaultId, path, content);
      announce();
    });
  });
  ctx.vault.onChanged(({ kind, vaultId, path, force }) => {
    if (vaultId === undefined) {
      void rebuildAll(force === true);
    } else if (kind === 'delete' && path !== undefined) {
      inOrder(vaultId, () => drop(vaultId, path));
    } else if (kind === 'write' && path !== undefined) {
      inOrder(vaultId, () => reread(vaultId, path));
    } else {
      inOrder(vaultId, () => {
        void index.requestRebuild(vaultId, { force: force === true }).then(announce);
      });
    }
  });
}
