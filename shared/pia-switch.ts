/** Pia's switch (Settings, Pia; ADR-0219): it is the switch of the plugin that is her, and it holds at once. */
import { pluginEnabled } from './plugin-api/manifest';

/** The plugin that is Pia. Its folder and id are those of the first days. */
export const PIA_PLUGIN = 'assistant';

/** Whether she is switched on; the settings are read a moment after the window opens, and until then she is. */
export function piaOn(config: { readonly plugins: Parameters<typeof pluginEnabled>[1] } | null): boolean {
  return config === null || pluginEnabled({ id: PIA_PLUGIN }, config.plugins);
}
