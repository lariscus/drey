import type { WorkspaceManager } from '../workspace';
import { IPC_CHANNELS } from '../../shared/ipc-api';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}));

import { registerWorkspaceHandlers } from './workspace-handlers';

describe('workspace:forget (D-175)', () => {
  const setup = (activeId: string): { refreshes: number[]; forgotten: string[] } => {
    handlers.clear();
    const seen = { refreshes: [] as number[], forgotten: [] as string[] };
    const workspaces = {
      onChange: () => undefined,
      state: () => ({ enabled: true, workspaces: [], activeId, newWorkspacesIn: '' }),
      forget: (id: string) => {
        seen.forgotten.push(id);
        return { enabled: true, workspaces: [], activeId, newWorkspacesIn: '' };
      },
    } as unknown as WorkspaceManager;
    registerWorkspaceHandlers({
      workspaces,
      getMainWindow: () => null,
      fullVaultRefresh: () => seen.refreshes.push(1),
      syncVaultWatcher: async () => undefined,
    });
    return seen;
  };

  it('runs no refresh round when the workspace is not the open one: only the list changes', async () => {
    const seen = setup('drey');
    await handlers.get(IPC_CHANNELS.workspaceForget)!({}, 'lariscus');
    expect(seen.forgotten).toEqual(['lariscus']);
    expect(seen.refreshes).toEqual([]);
  });

  it('runs the refresh round when the open workspace is removed', async () => {
    const seen = setup('drey');
    await handlers.get(IPC_CHANNELS.workspaceForget)!({}, 'drey');
    expect(seen.refreshes).toEqual([1]);
  });
});

describe('the open workspace changes', () => {
  it.each([
    ['switch', IPC_CHANNELS.workspaceSwitch],
    ['forget', IPC_CHANNELS.workspaceForget],
  ])('%s answers without waiting for the watcher: the window waits for it with its input held', async (_name, channel) => {
    handlers.clear();
    let refreshed = 0;
    const state = { enabled: true, workspaces: [], activeId: 'drey', newWorkspacesIn: '' };
    registerWorkspaceHandlers({
      workspaces: { onChange: () => undefined, state: () => state, switchTo: () => undefined, forget: () => state } as unknown as WorkspaceManager,
      getMainWindow: () => null,
      fullVaultRefresh: () => (refreshed += 1),
      syncVaultWatcher: () => new Promise<void>(() => undefined),
    });
    const answered = Promise.resolve(handlers.get(channel)!({}, 'drey')).then(() => 'answered');
    expect(await Promise.race([answered, new Promise((resolve) => setTimeout(() => resolve('hangs'), 50))])).toBe('answered');
    expect(refreshed).toBe(1);
  });
});
