import { describe, expect, it } from 'vitest';
import { PLUGIN_IPC_CHANNELS } from '../../shared/plugin-api/plugin-ipc';
import { sendToWindow } from './window-event';

describe('sendToWindow (ctx.ipc.emitTo)', () => {
  const payload = { pluginId: 'terminal', event: 'data', data: { chunk: 'a' } };

  it('sends the event to the named window over the plugin channel', () => {
    const sent: unknown[] = [];
    sendToWindow({ isDestroyed: () => false, send: (...args) => void sent.push(args) }, payload);
    expect(sent).toEqual([[PLUGIN_IPC_CHANNELS.pluginEvent, payload]]);
  });

  it('sends nothing for a window that is closing or gone', () => {
    const sent: unknown[] = [];
    sendToWindow({ isDestroyed: () => true, send: (...args) => void sent.push(args) }, payload);
    sendToWindow(undefined, payload);
    expect(sent).toEqual([]);
  });
});
