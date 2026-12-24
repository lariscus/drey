import { TestBed } from '@angular/core/testing';
import type { DreyApi, WorkspaceState } from '../../../shared/ipc-api';
import { PaneService } from '../panes';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';
import { SessionService } from './session.service';
import type { SessionSnapshot, SessionTab } from './session-snapshot';

/** A folder of the open workspace is missing: what is typed is kept like always, and the stored session loses nothing. */
describe('SessionService: a folder of the workspace is missing', () => {
  const KEY = 'drey.session:w';
  /** The folders that are there: `m` the main folder, `n` the notes folder, `f` another. */
  let there: Set<string>;
  let backups: Map<string, string>;
  let session: SessionService;
  let editor: EditorService;
  let panes: PaneService;

  const file = (vaultId: string, path: string, backupId?: string): SessionTab => ({ vaultId, path, kind: 'text', onDisk: true, ...(backupId === undefined ? {} : { backupId }) });
  const texts = (): string[][] => editor.openDocs().map((doc) => [doc.key, doc.bufferContent]).sort();
  const band = (): (string | null)[] => panes.band().map((id) => panes.pane(id)?.active ?? null);
  const stored = (): SessionSnapshot => JSON.parse(localStorage.getItem(KEY)!) as SessionSnapshot;

  /** A start over the same disk; the one before ended as in a crash: only what it had stored by itself is there. */
  async function start(): Promise<void> {
    TestBed.resetTestingModule();
    session = TestBed.inject(SessionService);
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    vi.spyOn(TestBed.inject(WorkspaceService) as unknown as { startOver(): void }, 'startOver').mockImplementation(() => undefined);
    await TestBed.inject(VaultService).refresh();
    await session.restore();
  }

  function store(tabs: SessionTab[], keys: string[]): void {
    const panesOf = Object.fromEntries(keys.map((key, at) => [`p${at + 1}`, { id: `p${at + 1}`, tabs: [key], active: key }]));
    const children = keys.map((_, at) => ({ kind: 'leaf' as const, paneId: `p${at + 1}` }));
    const layout: SessionSnapshot['layout'] = { root: { kind: 'split', id: 'band', direction: 'row', children, sizes: keys.map(() => 1) }, panes: panesOf, focusedId: 'p1', active: 'p1' };
    localStorage.setItem(KEY, JSON.stringify({ version: 2, savedAt: 0, tabs, layout } satisfies SessionSnapshot));
  }

  beforeEach(() => {
    localStorage.clear();
    there = new Set(['m', 'n', 'f']);
    backups = new Map([['copy', 'typed before']]);
    const known = (id: string) => ({ id, name: id, path: `E:/${id}`, exists: there.has(id), active: id === 'm' && there.has('m') });
    window.dreyApi = {
      getWorkspaces: () => Promise.resolve({ enabled: true, workspaces: [], activeId: 'w', newWorkspacesIn: '' } as WorkspaceState),
      switchWorkspace: () => Promise.resolve(),
      getActiveVault: () => Promise.resolve(there.has('m') ? 'E:/m' : null),
      getActiveVaultId: () => Promise.resolve(there.has('m') ? 'm' : null),
      listVaults: () => Promise.resolve(['m', 'n', 'f'].map(known)),
      listVaultFiles: () => Promise.resolve([]),
      readVaultFile: (path: string, vaultId?: string) => (there.has(vaultId ?? 'm') ? Promise.resolve({ content: `disk ${path}`, modifiedMs: 1 }) : Promise.reject(new Error('ENOENT'))),
      readSessionBackup: (id: string) => Promise.resolve(backups.has(id) ? { content: backups.get(id)!, savedMs: 10 } : null),
      writeSessionBackup: (id: string, text: string) => Promise.resolve(void backups.set(id, text)),
      listSessionBackups: () => Promise.resolve([...backups.keys()]),
      deleteSessionBackups: (ids: string[]) => Promise.resolve(ids.forEach((id) => backups.delete(id))),
    } as unknown as DreyApi;
    store([file('m', 'plan.md', 'copy'), file('n', 'today.md'), file('m', 'soil.md'), file('f', 'code.md')], ['m::plan.md', 'n::today.md', 'm::soil.md', 'f::code.md']);
  });
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  const BEFORE = [['f::code.md', 'disk code.md'], ['m::plan.md', 'typed before'], ['m::soil.md', 'disk soil.md'], ['n::today.md', 'disk today.md']];

  it('keeps what is typed over a crash, opens what is there, and gives everything back with the folder', async () => {
    there.delete('m');
    await start();
    expect(texts()).toEqual([['f::code.md', 'disk code.md'], ['n::today.md', 'disk today.md']]);
    editor.openScratch('untitled.md', 'typed meanwhile');
    expect(await session.flushNow()).toBe(true);
    expect([...backups.values()]).toEqual(['typed before', 'typed meanwhile']);
    for (let n = 0; n < 2; n++) {
      await start();
      expect(texts()).toContainEqual(['untitled.md', 'typed meanwhile']);
      await session.flushNow();
    }

    there.add('m');
    await start();
    expect(texts()).toEqual([...BEFORE, ['untitled.md', 'typed meanwhile']]);
    expect(band().filter((key) => key !== 'untitled.md')).toEqual(['m::plan.md', 'n::today.md', 'm::soil.md', 'f::code.md']);
  });

  it.each([['m'], ['n'], ['f']])('loses no tab and no copy while only %s is missing', async (missing) => {
    there.delete(missing);
    await start();
    await session.flushNow();
    expect(stored().tabs).toHaveLength(4);
    there.add(missing);
    await start();
    expect(texts()).toEqual(BEFORE);
    expect(band()).toEqual(['m::plan.md', 'n::today.md', 'm::soil.md', 'f::code.md']);
  });

  it('brings the tabs back at once when the folder returns while Drey runs, and leaves the front as it is', async () => {
    there.delete('m');
    await start();
    editor.openScratch('untitled.md', 'typed meanwhile');
    there.add('m');
    await TestBed.inject(VaultService).refresh();
    TestBed.tick();
    await vi.waitFor(() => expect(texts()).toEqual([...BEFORE, ['untitled.md', 'typed meanwhile']]));
    await vi.waitFor(async () => expect(await session.flushNow()).toBe(true));
    expect(panes.focusedPane()?.active).toBe('untitled.md');
    expect(stored().tabs).toHaveLength(5);
    expect([...backups.values()]).toEqual(['typed before', 'typed meanwhile']);
  });

  it('keeps the tabs of a folder that goes while Drey runs', async () => {
    await start();
    editor.updateBuffer('m::soil.md', 'typed over it');
    there.delete('m');
    await TestBed.inject(VaultService).refresh();
    await session.flushNow();
    await start();
    expect(texts().map(([key]) => key)).toEqual(['f::code.md', 'n::today.md']);
    await session.flushNow();
    there.add('m');
    await start();
    expect(texts()).toContainEqual(['m::soil.md', 'typed over it']);
    expect(texts()).toContainEqual(['m::plan.md', 'typed before']);
  });

  it('leaves the workspace without saving, the text kept for the return', async () => {
    there.delete('m');
    await start();
    editor.openScratch('untitled.md', 'typed meanwhile');
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    const workspaces = TestBed.inject(WorkspaceService);
    await workspaces.switchTo('other');
    expect((workspaces as unknown as { startOver(): void }).startOver).toHaveBeenCalledOnce();
    expect([...backups.values()]).toEqual(['typed before', 'typed meanwhile']);
    expect(stored().tabs).toHaveLength(5);
  });

  it('drops the tab of a folder that was taken out of the workspace once every folder is there', async () => {
    store([file('x', 'old.md'), file('n', 'today.md')], ['x::old.md', 'n::today.md']);
    there.delete('m');
    await start();
    await session.flushNow();
    expect(stored().tabs).toHaveLength(2);
    there.add('m');
    await start();
    await session.flushNow();
    expect(stored().tabs.map((tab) => tab.path)).toEqual(['today.md']);
  });

  /** The folder is reported back: what its files answer is up to `readVaultFile`. */
  async function comesBack(folder: string): Promise<void> {
    there.add(folder);
    await TestBed.inject(VaultService).refresh();
    TestBed.tick();
  }
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 30));

  it.each([['cannot be read yet', 'EIO: the network name is gone'], ['is another drive now', 'ENOENT: no such file']])('keeps every tab of a folder that %s, and opens them once it is right', async (_what, reason) => {
    there.delete('m');
    await start();
    const read = window.dreyApi.readVaultFile;
    window.dreyApi.readVaultFile = () => Promise.reject(new Error(reason));
    await comesBack('m');
    await settled();
    expect(texts()).toHaveLength(2);
    await session.flushNow();
    expect(stored().tabs).toHaveLength(4);
    window.dreyApi.readVaultFile = read;
    await comesBack('m');
    await vi.waitFor(() => expect(texts()).toEqual(BEFORE));
    expect(band()).toEqual(['m::plan.md', 'n::today.md', 'm::soil.md', 'f::code.md']);
  });

  it('lets go of the tab of a deleted note once its folder gives another file', async () => {
    there.delete('m');
    await start();
    const read = window.dreyApi.readVaultFile;
    window.dreyApi.readVaultFile = (path, vaultId) => (path === 'soil.md' ? Promise.reject(new Error('ENOENT')) : read(path, vaultId));
    await comesBack('m');
    await vi.waitFor(() => expect(texts()).toHaveLength(3));
    await session.flushNow();
    expect(stored().tabs.map((tab) => tab.path).sort()).toEqual(['code.md', 'plan.md', 'today.md']);
  });

  it('takes keys and stores while a folder that is back answers slowly, and what was typed meanwhile wins', async () => {
    const area = document.createElement('div');
    area.setAttribute('data-typing-area', '');
    document.body.append(area);
    there.delete('m');
    await start();
    const read = window.dreyApi.readVaultFile;
    let answer = (): void => undefined;
    const answered = new Promise<void>((done) => (answer = done));
    const reads = vi.fn((path: string, vaultId?: string) => answered.then(() => read(path, vaultId)));
    window.dreyApi.readVaultFile = reads;
    await comesBack('m');
    await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
    expect(area.hasAttribute('inert')).toBe(false);
    window.dreyApi.readVaultFile = read;
    await editor.openFile('plan.md', 'm', { keepFocused: true });
    window.dreyApi.readVaultFile = reads;
    editor.updateBuffer('m::plan.md', 'typed by hand');
    expect(await session.flushNow()).toBe(true);
    expect([...backups.values()]).toEqual(['typed before', 'typed by hand']);
    answer();
    await vi.waitFor(() => expect(texts()).toHaveLength(5));
    expect(await session.flushNow()).toBe(true);
    area.remove();
    expect(reads).toHaveBeenCalledTimes(2);
    expect(texts()).toEqual(expect.arrayContaining([['m::plan.md', 'typed by hand'], ['plan.md', 'typed before'], ['m::soil.md', 'disk soil.md']]));
    expect(area.hasAttribute('inert')).toBe(false);
  });

  it.each([[true, []], [false, ['typed before']]])('removing the workspace asks about the texts that wait (removed: %s)', async (answer, left) => {
    there.delete('m');
    await start();
    const workspaces = TestBed.inject(WorkspaceService);
    workspaces.state.set({ enabled: true, workspaces: [{ id: 'w', name: 'W', active: true, sources: [] }], activeId: 'w', newWorkspacesIn: '' } as unknown as WorkspaceState);
    const forget = vi.fn(() => Promise.resolve({ enabled: false, workspaces: [], activeId: null, newWorkspacesIn: '' } as WorkspaceState));
    window.dreyApi.forgetWorkspace = forget;
    const confirm = vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValueOnce(true).mockResolvedValue(answer);
    await workspaces.forget('w');
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('“W” keeps unsaved changes (1)') as string, confirmLabel: 'Remove without them' }));
    expect(forget).toHaveBeenCalledTimes(answer ? 1 : 0);
    expect([...backups.values()]).toEqual(left);
    expect(stored().tabs).toHaveLength(answer ? 3 : 4);
  });
});
