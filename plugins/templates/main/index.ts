import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api/main-plugin-api.js';
import { templatesGuide } from './templates-guide.js';

/** A rename in the active vault, as the window's recent list follows it. */
export interface TemplateRename {
  readonly from: string;
  readonly to: string;
}

/**
 * The Templates plugin's main side: the guide a model reads, and the renames. Only the main process hears where a renamed file or folder was before, and the
 * window's recent list names templates by path.
 */
const plugin: MainPluginModule = {
  activate(ctx: MainPluginContext) {
    ctx.guides.register(templatesGuide(() => ctx.appConfig.get().templates));
    ctx.vault.onChanged((event) => {
      const { from, path, vaultId } = event;
      if (event.kind !== 'rename' || from === undefined || path === undefined || from.vaultId !== vaultId) {
        return;
      }
      void ctx.vault.listVaults().then((vaults) => {
        if (vaults.find((vault) => vault.active)?.id === vaultId) {
          const rename: TemplateRename = { from: from.path, to: path };
          ctx.ipc.emit('renamed', rename);
        }
      });
    });
  },
};

export default plugin;
