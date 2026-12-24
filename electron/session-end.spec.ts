import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-api';
import { watchSessionEnd } from './session-end';

/** A window that only knows Windows' two messages about the end of the session. */
function fakeWindow() {
  const listeners = new Map<string, (event: { preventDefault: () => void }) => void>();
  const send = vi.fn();
  const window = { on: (event: string, listener: () => void) => listeners.set(event, listener), webContents: { send } };
  const preventDefault = vi.fn();
  return { window: window as unknown as BrowserWindow, send, preventDefault, emit: (event: string) => listeners.get(event)?.({ preventDefault }) };
}

describe('the end of the Windows session', () => {
  it('has the page store its unsaved text when Windows asks, and holds nothing up', () => {
    const { window, send, preventDefault, emit } = fakeWindow();
    const finishWrites = vi.fn();
    watchSessionEnd(window, finishWrites);
    emit('query-session-end');
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.sessionStoreNow);
    expect(finishWrites).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('finishes the writes that wait when the session ends', () => {
    const { window, emit } = fakeWindow();
    const finishWrites = vi.fn();
    watchSessionEnd(window, finishWrites);
    emit('session-end');
    expect(finishWrites).toHaveBeenCalledOnce();
  });
});
