import { dialog, ipcMain } from 'electron';
import { IPC_CHANNELS, PlantUmlRender, PlantUmlStatus } from '../../shared/ipc-api';
import { i18n } from '../../shared/i18n';
import { refocusRenderer } from '../focus';
import type { PlantUmlRenderer } from '../plantuml';

export interface PlantUmlHandlerDeps {
  plantuml: PlantUmlRenderer;
}

/** PlantUML IPC (req-654c): render, cancel, where the programs were found, pick one. */
export function registerPlantUmlHandlers({ plantuml }: PlantUmlHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.plantumlRender, (_event, requestId: unknown, source: unknown): Promise<PlantUmlRender> => {
    if (typeof requestId !== 'string' || typeof source !== 'string') {
      return Promise.resolve({ kind: 'error', message: 'bad request' });
    }
    return plantuml.render(requestId, source);
  });
  ipcMain.handle(IPC_CHANNELS.plantumlCancel, (_event, requestId: unknown): void => {
    if (typeof requestId === 'string') {
      plantuml.cancel(requestId);
    }
  });
  ipcMain.handle(IPC_CHANNELS.plantumlStatus, (): PlantUmlStatus => plantuml.status());
  ipcMain.handle(IPC_CHANNELS.plantumlPick, async (_event, which: unknown): Promise<string | null> => {
    const jar = which === 'jar';
    const result = await dialog.showOpenDialog({
      title: i18n.t(jar ? 'settings.plantuml.pick_jar' : 'settings.plantuml.pick_java'),
      properties: ['openFile'],
      filters: jar ? [{ name: 'plantuml.jar', extensions: ['jar'] }] : [],
    });
    refocusRenderer();
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });
}
