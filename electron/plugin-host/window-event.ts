import type { WebContents } from 'electron';
import { PLUGIN_IPC_CHANNELS, type PluginIpcEventPayload } from '../../shared/plugin-api/plugin-ipc';

/** Pushes a plugin event to one window (`ctx.ipc.emitTo`, SDK 1.196); a window that is gone gets nothing. */
export function sendToWindow(target: Pick<WebContents, 'isDestroyed' | 'send'> | undefined, payload: PluginIpcEventPayload): void {
  if (target !== undefined && !target.isDestroyed()) {
    target.send(PLUGIN_IPC_CHANNELS.pluginEvent, payload);
  }
}
