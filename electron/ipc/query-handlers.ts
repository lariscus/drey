import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { PluginHost } from '../plugin-host';

export interface QueryHandlerDeps {
  /** The tags feature's vocabulary comes from whichever plugin registered it. */
  pluginHost: PluginHost;
}

/**
 * Read-side index IPC: the base `search:vocabulary` pull (tag completion,
 * prefix colors), read through the section-search provider -- the Tags
 * plugin -- which stays the single data owner (ADR-0044); the pull is base
 * transport so base surfaces never hardcode a plugin id.
 */
export function registerQueryHandlers({ pluginHost }: QueryHandlerDeps): void {
  // Degenerates to empty arrays with no provider registered (tags plugin
  // disabled/failed): completion and prefix colors degrade, nothing throws.
  ipcMain.handle(IPC_CHANNELS.searchVocabulary, async () => {
    // Same activation gate — a boot-time pull must not read a provider
    // the tags plugin hasn't registered yet (milestone 61).
    await pluginHost.activationDone();
    const provider = pluginHost.getSectionSearchProvider();
    if (provider === null) {
      return { entries: [], prefixes: [], roles: [] };
    }
    return {
      entries: provider.vocabulary(),
      prefixes: provider.styles?.().prefixes ?? [],
      roles: provider.styles?.().roles ?? [],
    };
  });
}
