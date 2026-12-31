import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import { PLUGIN_ID_PATTERN } from '../../shared/plugin-api';
import type { IpcHandlerDeps } from './index';

/** `offered-plugins:*` (ADR-0233). The host has to know the shipped plugins before anything is said or installed. */
export function registerOfferedPluginHandlers({ offeredPlugins, pluginHost, getMainWindow }: IpcHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.offeredPluginsGet, async () => {
    await pluginHost.activationDone();
    return offeredPlugins.view();
  });
  ipcMain.handle(IPC_CHANNELS.offeredPluginsLook, async () => {
    await pluginHost.activationDone();
    return offeredPlugins.look();
  });
  ipcMain.handle(IPC_CHANNELS.offeredPluginsInstall, async (_event, id: unknown) => {
    if (typeof id !== 'string' || !PLUGIN_ID_PATTERN.test(id)) {
      throw new Error('malformed offered-plugins:install payload');
    }
    await pluginHost.activationDone();
    return offeredPlugins.install(id);
  });
  ipcMain.handle(IPC_CHANNELS.offeredPluginsCancel, () => offeredPlugins.cancel());
  offeredPlugins.onChange((view) => {
    const window = getMainWindow();
    if (window !== null && !window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.offeredPluginsChanged, view);
    }
  });
}
