import { TestBed } from '@angular/core/testing';
import type { DreyApi, WorkspaceState, WorkspaceView } from '../../../shared/ipc-api';
import { DockService } from '../dock';
import { PaneService } from '../panes';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { LeaveGuardService } from '../services/leave-guard.service';
import { SessionService } from '../session';
import { WorkspaceService } from '../workspace';
import { ViewService } from './view.service';

/** What the main process says while workspace `active` is open; null = plain vaults. */
function stateOf(active: string | null): WorkspaceState {
  const view = (id: string): WorkspaceView =>
    ({ id, name: id, active: id === active, exists: true, sources: ['main', 'shared'].map((kind) => ({ name: id, kind, vaultId: kind === 'main' ? `v-${id}` : 'v-shared', exists: true })) }) as unknown as WorkspaceView;
  return { enabled: active !== null, workspaces: active === null ? [] : [view('a'), view('b')], activeId: active, newWorkspacesIn: '' };
}

/** The main process: which workspace is open, what it does on a switch, and the copies of unsaved text. */
const main = {
  active: null as string | null,
  /** The next question for the workspaces gets no answer. */
  fails: false,
  onSwitch: async (_id: string): Promise<void> => undefined,
  push: (_state: WorkspaceState): void => undefined,
  backups: new Map<string, string>(),
};

function fakeApi(): DreyApi {
  const vaultId = main.active === null ? 'v-plain' : `v-${main.active}`;
  const vault = { id: vaultId, name: vaultId, path: `E:/${vaultId}`, exists: true, active: true };
  return {
    getWorkspaces: () => {
      const { fails } = main;
      main.fails = false;
      return fails ? Promise.reject(new Error('no answer')) : Promise.resolve(stateOf(main.active));
    },
    onWorkspaceChanged: (listener: typeof main.push) => void (main.push = listener),
    switchWorkspace: async (id: string) => {
      await main.onSwitch(id);
      main.active = id;
    },
    getActiveVault: () => Promise.resolve(vault.path),
    getActiveVaultId: () => Promise.resolve(vault.id),
    listVaults: () => Promise.resolve([vault, { ...vault, id: 'v-shared', active: false }]),
    listVaultFiles: () => Promise.resolve([]),
    readVaultFile: (path: string) => Promise.resolve({ content: `disk of ${path}`, modifiedMs: 1 }),
    readSessionBackup: (id: string) => Promise.resolve(main.backups.has(id) ? { content: main.backups.get(id), base: null } : null),
    writeSessionBackup: async (id: string, text: string) => void main.backups.set(id, text),
    listSessionBackups: () => Promise.resolve([...main.backups.keys()]),
    deleteSessionBackups: async (ids: string[]) => ids.forEach((id) => main.backups.delete(id)),
  } as unknown as DreyApi;
}

/** A window that starts on workspace `active`, as after a reload: every service new, only `localStorage` stays. */
async function startWindow(active: string | null = main.active) {
  main.active = active;
  TestBed.resetTestingModule();
  window.dreyApi = fakeApi();
  const workspaces = TestBed.inject(WorkspaceService);
  await workspaces.ready;
  vi.spyOn(workspaces as unknown as { startOver(): void }, 'startOver').mockImplementation(() => undefined);
  const session = TestBed.inject(SessionService);
  await new Promise((resolve) => setTimeout(resolve));
  await session.restore();
  const views = TestBed.inject(ViewService);
  views.adoptBaselines();
  return {
    workspaces,
    session,
    views,
    dock: TestBed.inject(DockService),
    editor: TestBed.inject(EditorService),
    tabs: () => TestBed.inject(PaneService).tabsOfView(views.activeId()),
  };
}

const widthIn = (workspace: string): number | undefined => {
  const raw = localStorage.getItem(`drey.dock:${workspace}`);
  return raw === null ? undefined : (JSON.parse(raw) as { views: Record<string, { leftW: number }> }).views['notes']!.leftW;
};

beforeEach(() => {
  localStorage.clear();
  Object.assign(main, { active: null, fails: false, onSwitch: async () => undefined, backups: new Map() });
});
afterEach(() => {
  delete (window as { dreyApi?: unknown }).dreyApi;
  localStorage.clear();
});

describe('views and docks per workspace', () => {
  it('a view saved in one workspace is unchanged in another, and Revert view closes no tab there', async () => {
    const inB = await startWindow('b');
    await inB.editor.openFile('b.md');
    inB.views.saveActive();
    await inB.session.flushNow();

    const inA = await startWindow('a');
    await inA.editor.openFile('a.md');
    inA.views.saveActive();
    await inA.session.flushNow();

    const back = await startWindow('b');
    expect(back.tabs()).toEqual(['v-b::b.md']);
    expect(back.views.modified()).toBe(false);
    await back.views.revertActive();
    expect(back.tabs()).toEqual(['v-b::b.md']);
  });

  it('Save view, Revert view and Reset layout work on the layout of the open workspace alone', async () => {
    const inB = await startWindow('b');
    inB.dock.setDockWidth('left', 300);
    inB.views.saveActive();
    const kept = [localStorage.getItem('drey.dock:b'), localStorage.getItem('drey.views.saved:b')];

    const inA = await startWindow('a');
    expect(inA.dock.dockWidth('left')).toBe(320);
    inA.dock.setDockWidth('left', 410);
    inA.views.saveActive();
    inA.views.resetActive();
    expect(inA.dock.dockWidth('left')).toBe(320);
    await inA.views.revertActive();
    expect(inA.dock.dockWidth('left')).toBe(410);

    expect([localStorage.getItem('drey.dock:b'), localStorage.getItem('drey.views.saved:b')]).toEqual(kept);
    expect(localStorage.getItem('drey.dock')).toBeNull();
    expect((await startWindow('b')).dock.dockWidth('left')).toBe(300);
  });

  it('plain vaults keep the keys without an id', async () => {
    (await startWindow(null)).dock.setDockWidth('left', 300);
    expect(Object.keys(localStorage).filter((key) => key.includes(':'))).toEqual([]);
    expect((await startWindow(null)).dock.dockWidth('left')).toBe(300);
  });
});

describe('the layout every workspace shared until now', () => {
  /** What a build before this one left: the docks and the saved view under the keys without an id, `tabs` in it. */
  async function shared(tabs: readonly string[], vaultId?: string): Promise<void> {
    const old = await startWindow(null);
    old.dock.setDockWidth('left', 333);
    for (const tab of tabs) {
      await old.editor.openFile(tab, vaultId, { keepFocused: true });
    }
    old.views.saveActive();
    localStorage.removeItem('drey.session');
  }

  /** Opens `path` in workspace `id` with the build before: its session, nothing of its own for docks and views. */
  async function sessionOf(id: string, path: string): Promise<void> {
    const before = await startWindow(id);
    await before.editor.openFile(path);
    await before.session.flushNow();
    localStorage.removeItem(`drey.dock:${id}`);
    localStorage.removeItem(`drey.views.saved:${id}`);
  }

  it('is what each workspace starts from: same docks, unchanged, its own tabs kept on Revert view', async () => {
    await shared(['old.md']);
    await sessionOf('a', 'a.md');
    await sessionOf('b', 'b.md');
    const stored = [localStorage.getItem('drey.dock'), localStorage.getItem('drey.views.saved')];

    for (const id of ['a', 'b']) {
      const { dock, views, tabs } = await startWindow(id);
      expect(dock.dockWidth('left')).toBe(333);
      expect(views.modified()).toBe(false);
      dock.setDockWidth('left', 450);
      expect(views.modified()).toBe(true);
      await views.revertActive();
      expect(dock.dockWidth('left')).toBe(333);
      expect(tabs()).toEqual([`v-${id}::${id}.md`]);
      expect(views.modified()).toBe(false);
    }
    expect([localStorage.getItem('drey.dock'), localStorage.getItem('drey.views.saved')]).toEqual(stored);
  });

  it('gives a workspace its own tabs from the first showing on: one opened later marks the view', async () => {
    await shared(['old.md']);
    await sessionOf('b', 'b.md');
    const { views, editor, tabs } = await startWindow('b');
    await editor.openFile('later.md', undefined, { keepFocused: true });
    expect(views.modified()).toBe(true);
    await views.revertActive();
    expect(tabs()).toEqual(['v-b::b.md']);
  });

  it('keeps the saved tabs in the workspace whose vault they are in, and in no other', async () => {
    await shared(['a.md'], 'v-a');
    await sessionOf('a', 'a.md');
    await sessionOf('b', 'b.md');
    await startWindow('b');
    await startWindow('a');
    const savedTabs = (id: string): string => JSON.stringify(JSON.parse(localStorage.getItem(`drey.views.saved:${id}`)!).views.notes.panes);
    expect(savedTabs('a')).toContain('v-a::a.md');
    expect(savedTabs('b')).toContain('v-b::b.md');
    expect(savedTabs('b')).not.toContain('v-a::');
  });

  it('takes no tabs over whose vault both workspaces hold: nothing says which one saved them', async () => {
    await shared(['s.md'], 'v-shared');
    await sessionOf('b', 'b.md');
    const { views, tabs } = await startWindow('b');
    expect(views.modified()).toBe(false);
    await views.revertActive();
    expect(tabs()).toEqual(['v-b::b.md']);
  });
});

describe('the list of views is one for all workspaces', () => {
  it('a new view stands in the other workspace too, on the frame and unchanged; a new name shows there', async () => {
    const inA = await startWindow('a');
    inA.dock.setDockWidth('left', 410);
    const id = inA.views.saveCurrentAs('Review');
    inA.views.rename(id, 'Weekly review');

    const { views, dock, tabs } = await startWindow('b');
    expect(views.views().map((v) => v.label)).toEqual(['Notes', 'Weekly review']);
    views.switchTo(id);
    expect(dock.dockWidth('left')).toBe(320);
    expect(tabs()).toEqual([]);
    expect(views.modified()).toBe(false);
  });

  it('a deleted view leaves nothing in the other workspace, which shows Notes and keeps its unsaved text', async () => {
    const inB = await startWindow('b');
    const id = inB.views.saveCurrentAs('Review');
    inB.editor.openScratch('untitled.md', 'typed');
    await inB.session.flushNow();
    expect(localStorage.getItem('drey.dock:b')).toContain(id);
    expect(localStorage.getItem('drey.views.saved:b')).toContain(id);

    await (await startWindow('a')).views.remove(id);

    const { views, editor, session, tabs } = await startWindow('b');
    expect(views.activeId()).toBe('notes');
    expect(tabs()).toEqual(['untitled.md']);
    expect(editor.docFor('untitled.md')?.bufferContent).toBe('typed');
    await session.flushNow();
    expect(Object.entries(localStorage).filter(([, value]) => String(value).includes(id))).toEqual([]);
  });

  it('no layout goes when the list is damaged: nothing says then that a view was deleted', async () => {
    const id = (await startWindow('b')).views.saveCurrentAs('Review');
    localStorage.setItem('drey.views', '{ damaged');
    await startWindow('b');
    expect(localStorage.getItem('drey.dock:b')).toContain(id);
    expect(localStorage.getItem('drey.views.saved:b')).toContain(id);
  });
});

describe('a start on which the main process does not say which workspace is open', () => {
  it('shows the layout without an id, and writes there until the window starts over', async () => {
    const inB = await startWindow('b');
    inB.dock.setDockWidth('left', 410);
    await inB.editor.openFile('b.md');
    inB.views.saveActive();
    await inB.session.flushNow();
    const kept = ['drey.dock:b', 'drey.views.saved:b', 'drey.session:b'].map((key) => localStorage.getItem(key));

    main.fails = true;
    const lost = await startWindow('b');
    main.push(stateOf('b'));
    lost.dock.setDockWidth('left', 345);
    await lost.editor.openFile('later.md');
    lost.views.saveActive();
    await lost.session.flushNow();
    expect(['drey.dock:b', 'drey.views.saved:b', 'drey.session:b'].map((key) => localStorage.getItem(key))).toEqual(kept);

    const back = await startWindow('b');
    expect([back.dock.dockWidth('left'), back.tabs()]).toEqual([410, ['v-b::b.md']]);
  });
});

describe('a switch of workspace', () => {
  it('stores the old layout and the tabs still waiting under the old workspace, then shows the new one; A, B, A', async () => {
    const inA = await startWindow('a');
    inA.dock.setDockWidth('left', 300);
    await inA.editor.openFile('a.md');
    expect(localStorage.getItem('drey.session:a')).toBeNull(); // the save waits
    await inA.workspaces.switchTo('b');
    expect(localStorage.getItem('drey.session:a')).toContain('a.md');
    expect([widthIn('a'), widthIn('b')]).toEqual([300, undefined]);

    const inB = await startWindow();
    inB.dock.setDockWidth('left', 410);
    await inB.workspaces.switchTo('a');

    const back = await startWindow();
    expect([back.dock.dockWidth('left'), back.tabs()]).toEqual([300, ['v-a::a.md']]);
    expect([widthIn('a'), widthIn('b')]).toEqual([300, 410]);
  });

  it('a switch that is refused changes nothing: the layout goes on under the open workspace', async () => {
    const { workspaces, dock } = await startWindow('a');
    TestBed.inject(LeaveGuardService).register(() => Promise.resolve(false));
    await workspaces.switchTo('b');
    dock.setDockWidth('left', 345);
    expect(main.active).toBe('a');
    expect([widthIn('a'), widthIn('b')]).toEqual([345, undefined]);
  });

  it('a switch that fails half way writes no layout under the workspace main named already', async () => {
    (await startWindow('b')).dock.setDockWidth('left', 410);
    const { workspaces, dock, views } = await startWindow('a');
    main.onSwitch = async (id) => {
      main.push(stateOf(id));
      dock.setDockWidth('left', 300);
      throw new Error('main did not answer');
    };
    await expect(workspaces.switchTo('b')).rejects.toThrow('main did not answer');
    expect(workspaces.state().activeId).toBe('b');
    dock.setDockWidth('left', 345);
    views.saveActive();
    expect([widthIn('a'), widthIn('b')]).toEqual([345, 410]);
    expect(localStorage.getItem('drey.views.saved:b')).not.toContain('345');
  });

  it('what is dragged between the answer and the reload still goes to the old workspace', async () => {
    const { workspaces, dock } = await startWindow('a');
    main.onSwitch = async (id) => main.push(stateOf(id));
    await workspaces.switchTo('b');
    dock.setDockWidth('left', 345);
    expect([widthIn('a'), widthIn('b')]).toEqual([345, undefined]);
  });

  it('a tab with unsaved text stays with its workspace, and the view reads the same on the way back', async () => {
    const inA = await startWindow('a');
    inA.editor.openScratch('untitled.md', 'typed');
    inA.views.saveActive();
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    await inA.workspaces.switchTo('b');

    const inB = await startWindow();
    expect(inB.tabs()).toEqual([]);
    expect(inB.views.modified()).toBe(false);
    await inB.workspaces.switchTo('a');

    const back = await startWindow();
    expect(back.editor.docFor('untitled.md')?.bufferContent).toBe('typed');
    expect(back.views.modified()).toBe(false);
  });
});
