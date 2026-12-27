import { describe, expect, it, vi } from 'vitest';

const handlers = vi.hoisted(() => new Map<string, (event?: unknown, payload?: unknown) => unknown>());
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: () => unknown) => handlers.set(channel, handler) },
}));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { WebContents } from 'electron';
import { registerDictationHandlers } from './dictation-handlers';

const page = {} as WebContents;
const microphone = { mainPage: () => page, listen: () => undefined, systemAllows: () => true };

/** req-876: the one channel behind every desktop microphone button. */
describe('dictation:start', () => {
  it('presses Win+H through the base helper', async () => {
    const calls: string[] = [];
    registerDictationHandlers({ platform: 'win32', run: (file, _args, done) => (calls.push(file), done(null)), ...microphone });

    await expect(handlers.get(IPC_CHANNELS.dictationStart)?.()).resolves.toEqual({ ok: true });
    expect(calls).toEqual(['powershell.exe']);
  });

  it('runs nothing off Windows', async () => {
    const run = vi.fn();
    registerDictationHandlers({ platform: 'darwin', run, ...microphone });

    await expect(handlers.get(IPC_CHANNELS.dictationStart)?.()).resolves.toMatchObject({ ok: false });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('dictation:microphone', () => {
  it('lets the main window’s page at it, and only while Windows does', () => {
    let allows = true;
    const listen = vi.fn();
    registerDictationHandlers({ platform: 'win32', run: vi.fn(), mainPage: () => page, listen, systemAllows: () => allows });
    const ask = (sender: unknown, open: unknown): unknown => handlers.get(IPC_CHANNELS.dictationMicrophone)?.({ sender }, open);

    expect([ask(page, true), ask(page, false)]).toEqual(['allowed', 'allowed']);
    allows = false;
    expect(ask(page, true)).toBe('forbidden');
    expect(listen.mock.calls).toEqual([[true], [false], [false]]);
    expect(ask({}, true)).toBe('forbidden');
    expect(listen).toHaveBeenCalledTimes(3);
  });
});
