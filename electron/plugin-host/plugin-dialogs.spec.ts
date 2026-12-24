import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginDialogs } from './plugin-dialogs';

const electron = vi.hoisted(() => ({
  open: vi.fn(async (..._args: unknown[]) => ({ canceled: false, filePaths: ['C:/a.txt'] })),
  box: vi.fn(async (..._args: unknown[]) => ({ response: 1 })),
  asking: { isDestroyed: () => false },
}));
vi.mock('electron', () => ({
  dialog: { showOpenDialog: electron.open, showMessageBox: electron.box },
  webContents: { fromId: (id: number) => (id === 7 ? {} : undefined) },
  BrowserWindow: { fromWebContents: () => electron.asking },
}));

const main = { isDestroyed: () => false };
const dialogs = (window: unknown = main): PluginDialogs => new PluginDialogs(() => window as never);

describe('the dialogs a plugin asks for', () => {
  beforeEach(() => vi.clearAllMocks());

  it('belong to the window that asked, else to the main window, and stand alone without one', async () => {
    await dialogs().pickFile({ windowId: 7 });
    await dialogs().pickFile({ windowId: 8 });
    await dialogs({ isDestroyed: () => true }).pickFile({});
    expect(electron.open.mock.calls.map((call) => call[0])).toEqual([electron.asking, main, { properties: ['openFile'] }]);
  });

  it('picks files or a folder, and answers nothing when cancelled', async () => {
    expect(await dialogs().pickFile({ multiple: true, filters: [{ name: 'Text', extensions: ['txt'] }] })).toEqual(['C:/a.txt']);
    expect(electron.open.mock.calls[0]?.[1]).toEqual({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Text', extensions: ['txt'] }] });
    electron.open.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await dialogs().pickFile({ kind: 'folder', title: 'Where', startIn: 'C:/' })).toEqual([]);
    expect(electron.open.mock.calls[1]?.[1]).toEqual({ properties: ['openDirectory', 'createDirectory'], title: 'Where', defaultPath: 'C:/' });
  });

  it('asks with the harmless answer as the default', async () => {
    expect(await dialogs().ask({ message: 'Go on?', buttons: ['Go on', 'Cancel'], cancel: 1 })).toBe(1);
    expect(electron.box).toHaveBeenCalledWith(main, { type: 'question', message: 'Go on?', buttons: ['Go on', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
  });
});
