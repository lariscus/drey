import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CAPTURE_CHANNELS, type CaptureApi, type CaptureState } from '../../shared/ipc/quick-capture';

/** The slip's only bridge: what `CaptureApi` names, and nothing of `dreyApi` (ADR-0001). */
const captureApi: CaptureApi = {
  load: () => ipcRenderer.invoke(CAPTURE_CHANNELS.load),
  onShown: (listener) => {
    ipcRenderer.on(CAPTURE_CHANNELS.shown, (_event: IpcRendererEvent, state: CaptureState) => listener(state));
  },
  keep: (text) => ipcRenderer.send(CAPTURE_CHANNELS.keep, text),
  save: (text) => ipcRenderer.invoke(CAPTURE_CHANNELS.save, text),
  close: () => ipcRenderer.send(CAPTURE_CHANNELS.close),
  clip: () => ipcRenderer.invoke(CAPTURE_CHANNELS.clip),
  onClipping: (listener) => {
    ipcRenderer.on(CAPTURE_CHANNELS.clipping, (_event: IpcRendererEvent, clipping: string | null) => listener(clipping));
  },
  removeClipping: () => ipcRenderer.send(CAPTURE_CHANNELS.removeClipping),
  openNote: () => ipcRenderer.send(CAPTURE_CHANNELS.openNote),
  tags: () => ipcRenderer.invoke(CAPTURE_CHANNELS.tags),
};

contextBridge.exposeInMainWorld('captureApi', captureApi);
