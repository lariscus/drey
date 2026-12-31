// i18n: catalog
import type { PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { registerApprovals } from './approval-dialog';
import { registerBlenderPanel } from './blender-panel';
import { makeBridge } from './dom';
import { registerFilesMenu } from './files-menu';
import { makeTranslate } from './i18n';
import { registerPropsPanel } from './props-panel';
import { registerSettingsPage } from './settings-page';
import { BridgeState } from './state';

/**
 * The Blender plugin (req-638): two panels, the approval before Python
 * runs, the Files rows and Settings → Blender. Pia works in it from every
 * chat, through the main side (`main/blender-ability.ts`). Every call goes through the plugin's main
 * side; this side is plain DOM.
 */
let teardown: (() => void)[] = [];

const plugin: PluginRendererModule = {
  activate(api) {
    const t = makeTranslate(api);
    const bridge = makeBridge(api);
    const state = new BridgeState(bridge);
    state.start();
    const panel = registerBlenderPanel(api, t, bridge, state);
    teardown = [
      () => state.dispose(),
      panel.unregister,
      panel.dispose,
      registerPropsPanel(api, t, state),
      registerFilesMenu(api, t, bridge),
      registerSettingsPage(api, t, bridge, state),
      registerApprovals(api, t, bridge),
      bridge.on('showPanel', () => api.ui.revealWidget('blender')),
      () => void bridge.call('windowGone').catch(() => undefined),
    ];
    void bridge.call('windowReady').catch(() => undefined);
  },
  deactivate() {
    teardown.splice(0).forEach((undo) => undo());
  },
};

export default plugin;
