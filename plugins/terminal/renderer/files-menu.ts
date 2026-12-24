// i18n: catalog
import type { DreyPluginApi, FilesContextMenuTarget } from '../../../shared/plugin-api/renderer';
import type { TerminalPanel } from './terminal-panel';

/** The folder of the row: itself, or the one a file lies in. Relative to its vault, '' for the vault's own. */
function folderOf({ path, type }: Pick<FilesContextMenuTarget, 'path' | 'type'>): string {
  return type === 'directory' ? path : path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

/** *Open in terminal* in the Files panel. Main checks the folder as for every shell (ADR-0122). */
export function registerFilesMenu(api: DreyPluginApi, panel: Pick<TerminalPanel, 'openFolder'>): void {
  api.files.registerContextMenuItems((target) => [
    {
      label: api.i18n.t('terminal.action.open_here'),
      run: async () => {
        const root = (await api.vault.listVaults()).find(({ id }) => id === target.vaultId)?.path;
        if (root !== undefined) {
          const folder = folderOf(target);
          await panel.openFolder(folder === '' ? root : `${root.replace(/[\\/]+$/, '')}/${folder}`);
        }
      },
    },
  ]);
}
