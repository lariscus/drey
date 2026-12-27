import { describe, expect, it, vi } from 'vitest';

const windows = vi.hoisted(() => ({ all: [] as unknown[] }));
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => windows.all } }));

import { refocusRenderer } from './focus';

describe('refocusRenderer', () => {
  it('never takes a window nobody sees', () => {
    const window = (isVisible: boolean, isMinimized: boolean) => ({ isDestroyed: () => false, isVisible: () => isVisible, isMinimized: () => isMinimized, restore: vi.fn(), focus: vi.fn(), webContents: { getURL: () => 'app://drey/', focus: vi.fn() } });
    const [hidden, shown] = [window(false, false), window(true, false)];
    windows.all = [hidden, shown];
    refocusRenderer();
    expect([hidden.focus.mock.calls.length, shown.focus.mock.calls.length]).toEqual([0, 1]);
    windows.all = [hidden, window(false, true)];
    refocusRenderer();
    expect(hidden.focus).not.toHaveBeenCalled();
  });
});
