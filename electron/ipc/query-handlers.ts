import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { PluginHost } from '../plugin-host';

export interface QueryHandlerDeps {
  pluginHost: PluginHost;
}

/**
 * Read-side index IPC: the base `search:vocabulary` pull (tag completion,
 * prefix colors): the tags from Search's index, their look from the plugin
 * that registered one (Tags). Without that plugin the tags keep their
 * automatic colors and nothing throws.
 */
export function registerQueryHandlers({ pluginHost }: QueryHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.searchVocabulary, async () => {
    // A pull at the start must not read what is not registered yet (milestone 61).
    await pluginHost.activationDone();
    const { prefixes, roles = [] } = pluginHost.search.tagStyles();
    return { entries: pluginHost.getSectionSearchProvider()?.vocabulary() ?? [], prefixes, roles };
  });
}
