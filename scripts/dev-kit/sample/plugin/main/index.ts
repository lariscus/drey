import type { MainPluginModule } from '@drey/plugin-sdk';
import { webLinks } from '../shared/links';

const plugin: MainPluginModule = {
  activate(ctx) {
    ctx.ipc.handle('linksInFile', async (payload) => webLinks(await ctx.vault.read(String(payload))));
  },
};
export default plugin;
