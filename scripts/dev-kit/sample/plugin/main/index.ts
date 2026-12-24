import type { MainPluginModule } from '@drey/plugin-sdk';
import { countNote } from '../shared/count';

const plugin: MainPluginModule = {
  activate(ctx) {
    ctx.ipc.handle('countFile', async (payload) => countNote(await ctx.vault.read(String(payload))));
  },
};
export default plugin;
