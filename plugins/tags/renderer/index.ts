import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { registerTagsSettingsPage } from './settings.js';

/**
 * The Tags plugin's window half: the Settings → Tags page (rename and merge, tag roles, prefix colors). Search, the tag
 * completion and the tag pills are the base's.
 */
const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    registerTagsSettingsPage(api);
  },
};

export default plugin;
