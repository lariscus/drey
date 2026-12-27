import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { IpcHandlerDeps } from './index';

/** `new-plugin:*` (ADR-0197): the dialog *New plugin…*. A new workspace is announced as `workspace:create` does. */
export function registerPluginProjectHandlers({ pluginProjects, getMainWindow, fullVaultRefresh, syncVaultWatcher }: IpcHandlerDeps): void {
  const given = (name: unknown, parent: unknown): [string, string | null] => {
    if (typeof name !== 'string' || (parent !== null && typeof parent !== 'string')) {
      throw new Error('malformed new-plugin payload');
    }
    return [name, parent];
  };
  ipcMain.handle(IPC_CHANNELS.newPluginLook, (_event, name: unknown, parent: unknown) => pluginProjects.look(...given(name, parent)));
  ipcMain.handle(IPC_CHANNELS.newPluginCreate, async (_event, name: unknown, parent: unknown) => {
    const result = await pluginProjects.create(...given(name, parent), (progress) => getMainWindow()?.webContents.send(IPC_CHANNELS.newPluginProgress, progress));
    if (result.status === 'made') {
      fullVaultRefresh();
      await syncVaultWatcher();
    }
    return result;
  });
  ipcMain.handle(IPC_CHANNELS.newPluginStop, () => pluginProjects.stop());
}
