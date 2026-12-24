import { ipcMain, shell } from 'electron';
import { IPC_CHANNELS, type ServiceControlReply, type ServicePrefs, type ServicePrefsReply, type ServiceStatusReply } from '../../shared/ipc-api';
import { serviceControlRequestOf } from '../../shared/service-settings';
import type { DreyService } from '../service';

export interface ServiceHandlerDeps {
  dreyService: DreyService;
}

/** Settings, Background service: the preferences, the state and the actions of Drey Service. */
export function registerServiceHandlers({ dreyService }: ServiceHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.serviceStatus, (): Promise<ServiceStatusReply> => dreyService.control.status());
  ipcMain.handle(IPC_CHANNELS.servicePrefs, (): Promise<ServicePrefs> => dreyService.preferences.read());
  ipcMain.handle(IPC_CHANNELS.servicePrefsSet, (_event, change: unknown): Promise<ServicePrefsReply> => dreyService.preferences.write(change));
  ipcMain.handle(IPC_CHANNELS.serviceControl, async (_event, raw: unknown): Promise<ServiceControlReply> => {
    const request = serviceControlRequestOf(raw);
    return request === null ? { ok: false, error: 'unknown service control request' } : dreyService.control.control(request);
  });
  ipcMain.handle(IPC_CHANNELS.serviceLogs, async (): Promise<void> => {
    const failure = await shell.openPath(dreyService.logFolder);
    if (failure !== '') {
      throw new Error(failure);
    }
  });
}
