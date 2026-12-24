import type { MainPluginContext } from '../../shared/plugin-api';
import { rereadNote, shownVaultRounds } from '../../shared/shown-indexes';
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
      inOrder(vaultId, () => {
        index.removeFile(vaultId, path);
        announce();
      });
    } else if (kind === 'write' && path !== undefined) {
      inOrder(vaultId, () => rereadNote(ctx.vault, index, { vaultId, path }).then(announce));
    } else {
      inOrder(vaultId, () => {
        void index.requestRebuild(vaultId, { force: force === true }).then(announce);
      });
    }
  });
}
