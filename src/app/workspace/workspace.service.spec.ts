// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { WorkspaceState, WorkspaceView } from '../../../shared/ipc-api';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { LeaveGuardService } from '../services/leave-guard.service';
import { UnsavedTabsService } from '../services/unsaved-tabs.service';
import { ToastService } from '../states';
import { WorkspaceService } from './workspace.service';

function view(id: string, name: string, active: boolean): WorkspaceView {
  return {
    id,
    name,
    color: '',
    icon: '',
    mainFolder: `E:/Notes/${name}`,
    definitionIn: 'main',
    definitionFile: `E:/Notes/${name}/.drey/workspace.md`,
    ticketStore: `E:/Notes/${name}/.drey/tickets`,
    active,
    exists: true,
    purpose: '',
    sources: [{ name, kind: 'main', path: `E:/Notes/${name}`, written: '.', exists: true, located: false, vaultId: `v-${id}` }],
    noteFolders: {},
    problems: [],
  };
}

const STATE: WorkspaceState = {
  enabled: true,
  workspaces: [view('drey', 'Drey', true), view('lariscus', 'Lariscus', false)],
  activeId: 'drey',
  newWorkspacesIn: 'C:/Users/me/Drey',
  deviceNoteFolders: { daily: 'daily', templates: 'templates', prompts: 'prompts' },
};

/** The IPC calls these specs reach; the folder picker is a fake, no OS dialog opens. */
function fakeApi(picked: string | null, held: boolean) {
  return {
    getWorkspaces: vi.fn(async () => STATE),
    onVaultChanged: vi.fn(),
    onWorkspaceChanged: vi.fn(),
    pickWorkspaceFolder: vi.fn(async () => picked),
    inspectWorkspaceFolder: vi.fn(async () => ({ exists: true, empty: !held, repository: false, ...(held ? { workspace: { name: 'X', icon: '', purpose: '' } } : {}) })),
    openWorkspaceFolder: vi.fn(async () => ({ ok: true as const, id: 'other' })),
    forgetWorkspace: vi.fn(async () => STATE),
    removeWorkspaceSource: vi.fn(async (): Promise<WorkspaceState> => STATE),
    switchWorkspace: vi.fn(async () => undefined),
  };
}

function service(api: ReturnType<typeof fakeApi>): WorkspaceService {
  (window as unknown as { dreyApi: unknown }).dreyApi = api;
  TestBed.resetTestingModule();
  const ws = TestBed.inject(WorkspaceService);
  ws.state.set(STATE);
  return ws;
}

describe('WorkspaceService.addWorkspace (req-771)', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('does nothing when the picker is cancelled', async () => {
    const api = fakeApi(null, true);
    expect(await service(api).addWorkspace()).toEqual({ kind: 'cancelled' });
    expect(api.openWorkspaceFolder).not.toHaveBeenCalled();
  });

  it('reports a folder without a workspace and opens nothing', async () => {
    const api = fakeApi('E:/Elsewhere', false);
    expect(await service(api).addWorkspace()).toEqual({ kind: 'no_workspace', folder: 'E:/Elsewhere' });
    expect(api.openWorkspaceFolder).not.toHaveBeenCalled();
  });

  it('only reports a workspace already in the list, however the folder is spelled', async () => {
    const api = fakeApi('E:\\notes\\lariscus\\', true);
    expect(await service(api).addWorkspace()).toEqual({ kind: 'listed', id: 'lariscus' });
    expect(api.openWorkspaceFolder).not.toHaveBeenCalled();
  });

  it('adds a folder that holds a workspace and leaves the open one open', async () => {
    const api = fakeApi('E:/Other', true);
    expect(await service(api).addWorkspace()).toEqual({ kind: 'added', id: 'other' });
    expect(api.openWorkspaceFolder).toHaveBeenCalledWith('E:/Other');
    expect(api.switchWorkspace).not.toHaveBeenCalled();
  });
});

describe('WorkspaceService.forget (req-771)', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('asks, then removes a workspace that is not open without reloading', async () => {
    const api = fakeApi(null, true);
    const ws = service(api);
    const confirm = vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(true);
    await ws.forget('lariscus');
    expect(confirm).toHaveBeenCalledOnce();
    expect(api.forgetWorkspace).toHaveBeenCalledWith('lariscus');
  });

  it('removes nothing when the question is declined', async () => {
    const api = fakeApi(null, true);
    const ws = service(api);
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(false);
    await ws.forget('drey');
    expect(api.forgetWorkspace).not.toHaveBeenCalled();
  });
});

describe('WorkspaceService.forget of the open workspace with unsaved text', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    sessionStorage.clear();
  });

  function open(decision: 'save' | 'discard' | 'cancel') {
    const api = { ...fakeApi(null, true), pickSavePath: vi.fn(async () => null) };
    const ws = service(api);
    const session = { leave: vi.fn(async () => true), stay: vi.fn(), leaveUnstored: vi.fn(), dropUnsaved: vi.fn(async () => undefined), unsavedIn: vi.fn(async () => []), dropUnsavedIn: vi.fn(async () => undefined), waitingTexts: vi.fn(() => []) };
    ws.keepSession(session);
    TestBed.inject(EditorService).openScratch('untitled.md', 'typed');
    const dialogs = TestBed.inject(ConfirmDialogService);
    vi.spyOn(dialogs, 'confirm').mockResolvedValue(true);
    const decide = vi.spyOn(dialogs, 'decide').mockResolvedValue(decision);
    const reload = vi.spyOn(ws as unknown as { startOver(): void }, 'startOver').mockImplementation(() => undefined);
    return { api, ws, session, decide, reload };
  }

  it('Don\'t save stores none of it, and drops it once the workspace is off the list', async () => {
    const { api, ws, session, decide, reload } = open('discard');
    api.forgetWorkspace.mockImplementation(async () => (expect(session.dropUnsaved).not.toHaveBeenCalled(), STATE));
    await ws.forget('drey');
    expect(decide).toHaveBeenCalledExactlyOnceWith({ title: 'Remove workspace', message: 'Some tabs have unsaved changes. Save them before removing?' });
    expect(session.leave).not.toHaveBeenCalled();
    expect(session.leaveUnstored).toHaveBeenCalledOnce();
    expect(session.dropUnsaved).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the text in its tab when the workspace could not be removed', async () => {
    const { api, ws, session, reload } = open('discard');
    api.forgetWorkspace.mockRejectedValue(new Error('not written'));
    await expect(ws.forget('drey')).rejects.toThrow('not written');
    expect(session.dropUnsaved).not.toHaveBeenCalled();
    expect(session.stay).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each(['save', 'cancel'] as const)('removes nothing after %s when the text is still unsaved', async (decision) => {
    const { api, ws, session } = open(decision);
    await ws.forget('drey');
    expect(api.forgetWorkspace).not.toHaveBeenCalled();
    expect(session.leaveUnstored).not.toHaveBeenCalled();
  });
});

describe('Settings after removing the open workspace (D-175)', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    sessionStorage.clear();
  });

  it('is handed to the next start once, as the page to open', () => {
    const ws = service(fakeApi(null, true));
    expect(ws.takeReopenSettings()).toBeNull();
    sessionStorage.setItem('drey.settings.reopen', 'vault');
    expect(ws.takeReopenSettings()).toBe('vault');
    expect(ws.takeReopenSettings()).toBeNull();
  });
});

describe('WorkspaceService.create', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  it('names the ids whose tabs and layout are still kept, so that a new workspace gets none of them', async () => {
    localStorage.clear(); // what another spec of this worker kept is no workspace of this one
    localStorage.setItem('drey.session:removed', '{}');
    const createWorkspace = vi.fn(async () => ({ ok: true as const, id: 'removed-2' }));
    const ws = service({ ...fakeApi(null, false), createWorkspace } as ReturnType<typeof fakeApi>);
    await ws.create({ name: 'Removed', folders: [], readOnlyFolders: [] });
    expect(createWorkspace).toHaveBeenCalledWith({ name: 'Removed', folders: [], readOnlyFolders: [], usedIds: ['removed'] });
  });
});

describe('a change the main process refuses', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const refused = (): Promise<never> => Promise.reject(new Error('The workspace file cannot be read.'));

  it.each([
    ['a colour', (ws: WorkspaceService) => ws.update('drey', { color: '#93c47f' })],
    ['the read-only switch', (ws: WorkspaceService) => ws.setReadOnly('drey', 'x', true)],
    ['a branch', (ws: WorkspaceService) => ws.setBranch('drey', 'x', 'main')],
    ['a folder shown at its new place', (ws: WorkspaceService) => ws.locate('drey', 'v-x')],
    ['a move of the file', (ws: WorkspaceService) => ws.setDefinitionIn('drey', 'x')],
  ])('says so and reads the state again: %s', async (_name, change) => {
    const api = { ...fakeApi(null, false), updateWorkspace: vi.fn(refused), setWorkspaceSourceReadOnly: vi.fn(refused), setWorkspaceBranch: vi.fn(refused), setWorkspaceDefinitionIn: vi.fn(refused), locateWorkspaceSource: vi.fn(refused) };
    const ws = service(api);
    api.getWorkspaces.mockClear();
    await change(ws);
    expect(TestBed.inject(ToastService).current()).toMatchObject({ kind: 'error', text: 'Not changed. Check the workspace file.' });
    expect(api.getWorkspaces).toHaveBeenCalled();
  });
});

describe('the list of workspaces, read again after it could not be', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const UNREAD: WorkspaceState = { enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '', listUnread: true };

  /** The state the main process pushes, and whether the window may start over. */
  async function reopened(stays: boolean) {
    const api = fakeApi(null, false);
    const ws = service(api);
    ws.state.set(UNREAD);
    const session = { leave: vi.fn(async () => !stays), stay: vi.fn(), leaveUnstored: vi.fn(), dropUnsaved: vi.fn(async () => undefined), unsavedIn: vi.fn(async () => []), dropUnsavedIn: vi.fn(async () => undefined), waitingTexts: vi.fn(() => []) };
    ws.keepSession(session);
    const reload = vi.spyOn(ws as unknown as { startOver(): void }, 'startOver').mockImplementation(() => undefined);
    const push = api.onWorkspaceChanged.mock.calls[0]![0] as (state: WorkspaceState) => void;
    push(STATE);
    push(STATE);
    await new Promise((resolve) => setTimeout(resolve));
    return { ws, session, reload };
  }

  it('starts the window over on the workspace once its open tabs are kept', async () => {
    const { session, reload } = await reopened(false);
    expect(session.leave).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays with the open tabs as they are when they cannot be kept', async () => {
    const { ws, reload } = await reopened(true);
    expect(reload).not.toHaveBeenCalled();
    expect(ws.storageKey('tabs')).toBe('tabs');
  });
});

describe('WorkspaceService.switchTo with unsaved text', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  /** A switch that got through throws here instead of reloading the window. */
  function open(decision: 'save' | 'discard' | 'cancel') {
    const api = { ...fakeApi(null, true), switchWorkspace: vi.fn(async () => Promise.reject(new Error('switched'))), pickSavePath: vi.fn(async () => null) };
    const ws = service(api);
    TestBed.inject(EditorService).openScratch('untitled.md', 'typed');
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue(decision);
    return { api, ws };
  }

  it('stops when a save was cancelled or failed', async () => {
    const { api, ws } = open('save');
    await ws.switchTo('lariscus');
    expect(api.pickSavePath).toHaveBeenCalledOnce();
    expect(api.switchWorkspace).not.toHaveBeenCalled();
  });

  it('stops when a plugin asked and the owner stays, before anything else is asked', async () => {
    const { api, ws } = open('discard');
    TestBed.inject(LeaveGuardService).register(() => Promise.resolve(false));
    await ws.switchTo('lariscus');
    expect(TestBed.inject(ConfirmDialogService).decide).not.toHaveBeenCalled();
    expect(api.switchWorkspace).not.toHaveBeenCalled();
  });

  it('is held up by no guard that fails', async () => {
    const { ws } = open('discard');
    TestBed.inject(LeaveGuardService).register(() => Promise.reject(new Error('no answer')));
    await expect(ws.switchTo('lariscus')).rejects.toThrow('switched');
  });

  it('stops when a tab that saves by itself could not write its changes', async () => {
    const { api, ws } = open('discard');
    TestBed.inject(UnsavedTabsService).register(() => Promise.resolve(1));
    await ws.switchTo('lariscus');
    expect(api.switchWorkspace).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastService).current()?.kind).toBe('error');
  });

  it('names a write that takes long, and goes on only when the owner says so', async () => {
    vi.useFakeTimers();
    try {
      const { api, ws } = open('discard');
      TestBed.inject(UnsavedTabsService).hold(new Promise(() => undefined), 'Replace all');
      const dialogs = TestBed.inject(ConfirmDialogService);
      const stayed = ws.switchTo('lariscus');
      await vi.advanceTimersByTimeAsync(12_000);
      expect(dialogs.current()?.message).toContain('Replace all');
      dialogs.cancel();
      await stayed;
      expect(api.switchWorkspace).not.toHaveBeenCalled();

      const gone = expect(ws.switchTo('lariscus')).rejects.toThrow('switched');
      await vi.advanceTimersByTimeAsync(2000);
      dialogs.accept();
      await gone;
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops when the text could not be kept for the way back, and goes on once it is', async () => {
    const { api, ws } = open('discard');
    const session = { leave: vi.fn(async () => false), stay: vi.fn(), leaveUnstored: vi.fn(), dropUnsaved: vi.fn(async () => undefined), unsavedIn: vi.fn(async () => []), dropUnsavedIn: vi.fn(async () => undefined), waitingTexts: vi.fn(() => []) };
    ws.keepSession(session);
    await ws.switchTo('lariscus');
    expect(api.switchWorkspace).not.toHaveBeenCalled();

    session.leave.mockResolvedValue(true);
    await expect(ws.switchTo('lariscus')).rejects.toThrow('switched');
    expect(session.stay).toHaveBeenCalledOnce();
  });
});
