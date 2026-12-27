import { beforeEach, describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({ relaunch: vi.fn(), quit: vi.fn(), handlers: new Map<string, () => unknown>() }));
vi.mock('electron', () => ({
  app: { relaunch: electron.relaunch, quit: electron.quit, getPath: () => '' },
  ipcMain: { handle: (channel: string, handler: () => unknown) => electron.handlers.set(channel, handler) },
  shell: {},
}));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { registerAppHandlers, restartThrough } from './app-handlers';

describe('Restart', () => {
  beforeEach(() => electron.relaunch.mockClear());

  it('orders the new process only when the quit it asked for goes on, so a cancel leaves nothing behind', () => {
    let step: () => void = () => undefined;
    registerAppHandlers(() => null, restartThrough((then) => (step = then)));
    electron.handlers.get(IPC_CHANNELS.appRelaunch)?.();
    expect(electron.relaunch).not.toHaveBeenCalled();
    step();
    expect(electron.relaunch).toHaveBeenCalledOnce();
  });
});
