import { describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, () => Promise<unknown>>());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: () => Promise<unknown>) => handlers.set(channel, handler) },
}));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { registerDictationHandlers } from './dictation-handlers';

/** req-876: the one channel behind every desktop microphone button. */
describe('dictation:start', () => {
  it('presses Win+H through the base helper', async () => {
    const calls: string[] = [];
    registerDictationHandlers({ platform: 'win32', run: (file, _args, done) => (calls.push(file), done(null)) });

    await expect(handlers.get(IPC_CHANNELS.dictationStart)?.()).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['powershell.exe']);
  });

  it('runs nothing off Windows', async () => {
    const run = vi.fn();
    registerDictationHandlers({ platform: 'darwin', run });

    await expect(handlers.get(IPC_CHANNELS.dictationStart)?.()).resolves.toMatchObject({ ok: false });
    expect(run).not.toHaveBeenCalled();
  });
});
