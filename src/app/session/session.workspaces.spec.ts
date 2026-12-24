import { TestBed } from '@angular/core/testing';
import type { DreyApi, WorkspaceState } from '../../../shared/ipc-api';
import { ConfirmDialogService } from '../services/confirm-dialog.service';
import { EditorService } from '../services/editor.service';
import { VaultService } from '../vault';
import { WorkspaceService } from '../workspace';
import { SessionService } from './session.service';

const stateOf = (activeId: string | null): WorkspaceState => ({ enabled: activeId !== null, workspaces: [], activeId, newWorkspacesIn: '' });

/** The session is written where it was read, whatever the main process names later. */
describe('the session of a window and the workspace it was read for', () => {
  let first: () => Promise<WorkspaceState>;
  let push: (state: WorkspaceState) => void;
  let forget: () => Promise<WorkspaceState>;
  let backups: Map<string, string>;

  async function startWindow() {
    TestBed.resetTestingModule();
    window.dreyApi = {
      getWorkspaces: () => first(),
      onWorkspaceChanged: (listener: typeof push) => void (push = listener),
      switchWorkspace: () => Promise.resolve(),
      getActiveVault: () => Promise.resolve('E:/v'),
      getActiveVaultId: () => Promise.resolve('v'),
      listVaults: () => Promise.resolve([{ id: 'v', name: 'v', path: 'E:/v', exists: true, active: true }, { id: 'n', name: 'n', path: 'E:/n', exists: true, active: false }]),
      listVaultFiles: () => Promise.resolve([]),
      readVaultFile: (path: string) => Promise.resolve({ content: path, modifiedMs: 1 }),
      forgetWorkspace: () => forget(),
      readSessionBackup: (id: string) => Promise.resolve(backups.has(id) ? { content: backups.get(id)!, savedMs: 10 } : null),
      writeSessionBackup: (id: string, text: string) => Promise.resolve(void backups.set(id, text)),
      listSessionBackups: () => Promise.resolve([...backups.keys()]),
      deleteSessionBackups: (ids: string[]) => Promise.resolve(ids.forEach((id) => backups.delete(id))),
    } as unknown as DreyApi;
    const session = TestBed.inject(SessionService);
    const workspaces = TestBed.inject(WorkspaceService);
    vi.spyOn(workspaces as unknown as { startOver(): void }, 'startOver').mockImplementation(() => undefined);
    await TestBed.inject(VaultService).refresh();
    await session.restore();
    return { session, workspaces, editor: TestBed.inject(EditorService) };
  }

  /** Opens `path` in a window and stores it. */
  async function open(path: string): Promise<Awaited<ReturnType<typeof startWindow>>> {
    const started = await startWindow();
    await started.editor.openFile(path);
    await started.session.flushNow();
    return started;
  }

  const session = (id?: string): string | null => localStorage.getItem(id === undefined ? 'drey.session' : `drey.session:${id}`);

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    backups = new Map();
    first = () => Promise.resolve(stateOf(null));
  });
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  it('a start that did not learn the workspace replaces no tabs of it, once it is named', async () => {
    first = () => Promise.resolve(stateOf('b'));
    await open('b.md');
    const ofB = session('b');

    first = () => Promise.reject(new Error('no answer'));
    const { editor, session: window_ } = await startWindow();
    push(stateOf('b'));
    await editor.openFile('later.md');
    await window_.flushNow();
    expect(session('b')).toBe(ofB);
    expect(session()).toContain('later.md');
  });

  /** A shared definition that arrives with a clone brings its own id: the same folder, another name for it. */
  const at = (id: string, folder: string): WorkspaceState => ({ ...stateOf(id), workspaces: [{ id, mainFolder: folder, active: true, sources: [] }] as unknown as WorkspaceState['workspaces'] });

  it('goes along when the open workspace gets another id', async () => {
    first = () => Promise.resolve(at('mine', 'E:/w'));
    const { editor, session: window_ } = await open('a.md');
    push(at('shared', 'E:/w'));
    await editor.openFile('b.md');
    await window_.flushNow();
    expect(session('mine')).toBeNull();
    expect(session('shared')).toContain('b.md');
  });

  it('starts over on what is kept under the new id already, and replaces none of it', async () => {
    localStorage.setItem('drey.session:shared', 'its own tabs');
    first = () => Promise.resolve(at('mine', 'E:/w'));
    const { workspaces } = await open('a.md');
    push(at('shared', 'E:/w'));
    await vi.waitFor(() => expect((workspaces as unknown as { startOver(): void }).startOver).toHaveBeenCalledOnce());
    expect(session('shared')).toBe('its own tabs');
    expect(session('mine')).toContain('a.md');
  });

  it('gives back both texts of one note that two projects left unsaved', async () => {
    backups = new Map([['copy-a', 'typed now'], ['copy-b', 'typed before']]);
    const tab = (backupId: string) => ({ vaultId: 'n', path: 'today.md', kind: 'text', onDisk: true, backupId });
    const layout = { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: ['n::today.md'], active: 'n::today.md' } }, focusedId: 'p1' };
    localStorage.setItem('drey.session', JSON.stringify({ version: 2, savedAt: 1, tabs: [tab('copy-a'), tab('copy-b')], layout }));
    const { editor } = await startWindow();
    expect(editor.openDocs().map((doc) => [doc.key, doc.bufferContent])).toEqual([['n::today.md', 'typed now'], ['today.md', 'typed before']]);
  });

  /** Removes the open workspace, with one tab saved and one not, which had its copy on disk already. */
  async function removeOpen() {
    first = () => Promise.resolve(at('mine', 'E:/w'));
    const started = await open('saved.md');
    await started.editor.openFile('typed.md', undefined, { keepFocused: true });
    started.editor.updateBuffer(started.editor.openDocs().find((doc) => doc.path === 'typed.md')!.key, 'typed text');
    await started.session.flushNow();
    expect([...backups.values()]).toEqual(['typed text']);
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(true);
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    return started;
  }

  it('Don\'t save on removing the open workspace leaves no copy of the text and no tab that names one', async () => {
    forget = () => Promise.resolve(stateOf(null));
    const { workspaces } = await removeOpen();
    await workspaces.forget('mine');
    expect([...backups.keys()]).toEqual([]);
    expect(session('mine')).toContain('saved.md');
    expect(session('mine')).not.toContain('typed.md');
    expect(session()).toBeNull();
  });

  it('and touches nothing when the workspace could not be removed', async () => {
    forget = () => Promise.reject(new Error('not written'));
    const { workspaces, editor, session: window_ } = await removeOpen();
    await expect(workspaces.forget('mine')).rejects.toThrow('not written');
    expect(editor.openDocs().map((doc) => doc.bufferContent)).toContain('typed text');
    await window_.flushNow();
    expect([...backups.values()]).toEqual(['typed text']);
  });

  /** The workspace `mine`, left with one tab saved and one not, while `other` is open. */
  async function removeClosed(answer: 'save' | 'discard' | 'cancel') {
    await removeOpen();
    const both = { ...at('other', 'E:/o'), workspaces: [...at('other', 'E:/o').workspaces, { ...at('mine', 'E:/w').workspaces[0]!, name: 'Mine', active: false }] };
    first = () => Promise.resolve(both);
    const { workspaces } = await startWindow();
    const forgotten = vi.fn(() => Promise.resolve(at('other', 'E:/o')));
    forget = forgotten;
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'confirm').mockResolvedValue(true);
    const decide = vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue(answer);
    const switched = vi.spyOn(workspaces, 'switchTo').mockResolvedValue(undefined as never);
    await workspaces.forget('mine');
    return { decide, forgotten, switched };
  }

  it('removing a workspace that is not open asks about the unsaved text it keeps, and Don\'t save drops it', async () => {
    const { decide, forgotten } = await removeClosed('discard');
    expect(decide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining('“Mine” keeps unsaved changes (1)') as string, saveLabel: 'Open it' }));
    expect(forgotten).toHaveBeenCalledOnce();
    expect([...backups.keys()]).toEqual([]);
    first = () => Promise.resolve(at('mine', 'E:/w'));
    const { editor } = await startWindow();
    expect(editor.openDocs().map((doc) => doc.path)).toEqual(['saved.md']);
  });

  it.each([['save', 1], ['cancel', 0]] as const)('and keeps workspace and text after %s', async (answer, opened) => {
    const { forgotten, switched } = await removeClosed(answer);
    expect(forgotten).not.toHaveBeenCalled();
    expect(switched).toHaveBeenCalledTimes(opened);
    expect([...backups.values()]).toEqual(['typed text']);
  });

  it('a switch takes the open tabs of the notes folder along, unsaved text and all, and leaves the project’s behind', async () => {
    const two = (active: string): WorkspaceState => ({
      ...stateOf(active),
      workspaces: ['a', 'b'].map((id) => ({ id, mainFolder: `E:/${id}`, active: id === active, sources: [{ kind: 'main', vaultId: 'v' }] })) as unknown as WorkspaceState['workspaces'],
      notes: { id: 'n', mainFolder: 'E:/n', sources: [{ kind: 'main', vaultId: 'n' }] } as unknown as WorkspaceState['notes'],
    });
    first = () => Promise.resolve(two('a'));
    const { workspaces, editor, session: window_ } = await open('plan.md');
    await editor.openFile('today.md', 'n', { keepFocused: true });
    editor.updateBuffer('n::today.md', 'typed in the notes');
    await window_.flushNow();
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'decide').mockResolvedValue('discard');
    await workspaces.switchTo('b');
    first = () => Promise.resolve(two('b'));
    const next = await startWindow();
    expect(next.editor.openDocs().map((doc) => [doc.key, doc.bufferContent])).toEqual([['n::today.md', 'typed in the notes']]);
    expect(session('a')).toContain('plan.md');
  });

  it('the first workspace of a device takes the open tabs along', async () => {
    const { workspaces } = await open('plain.md');
    push(stateOf('new'));
    await workspaces.switchTo('new', true);
    expect(session('new')).toContain('plain.md');
  });

  it('and replaces none of its own when it was on this device before', async () => {
    localStorage.setItem('drey.session:old', 'its own tabs');
    const { workspaces } = await open('plain.md');
    push(stateOf('old'));
    await workspaces.switchTo('old', true);
    expect(session('old')).toBe('its own tabs');
    expect(session()).toContain('plain.md');
  });

  /** Lists from before that name one copy twice: `untitled.md` with the text `copy`, and a clean note in each. */
  function share(...keys: string[]): void {
    backups = new Map([['copy', 'typed']]);
    const tabs = [{ vaultId: null, path: 'untitled.md', kind: 'text', onDisk: false, backupId: 'copy' }, { vaultId: 'v', path: 'plan.md', kind: 'text', onDisk: true }];
    const layout = { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: ['untitled.md', 'v::plan.md'], active: 'untitled.md' } }, focusedId: 'p1' };
    keys.forEach((key) => localStorage.setItem(key, JSON.stringify({ version: 2, savedAt: 1, tabs, layout })));
  }
  const shown = (editor: EditorService): string[] => editor.openDocs().map((doc) => doc.path);

  it('a text of a workspace that the list of plain vaults names too shows in the workspace only, and stays there', async () => {
    share('drey.session', 'drey.session:a');
    const unread: WorkspaceState = { ...stateOf(null), listUnread: true };
    first = () => Promise.resolve(unread);
    const { editor, workspaces } = await startWindow();
    expect(shown(editor)).toEqual(['plan.md']);
    push(stateOf('b'));
    const over = (workspaces as unknown as { startOver(): void }).startOver;
    await vi.waitFor(() => expect(over).toHaveBeenCalled());
    expect(session('b') ?? '').not.toContain('copy');
    first = () => Promise.resolve(stateOf('a'));
    expect(shown((await startWindow()).editor)).toEqual(['untitled.md', 'plan.md']);
    expect([...backups]).toEqual([['copy', 'typed']]);
  });

  it('a text two workspaces name comes back in both, and giving it up in one leaves the other its copy', async () => {
    share('drey.session:a', 'drey.session:b');
    first = () => Promise.resolve(stateOf('b'));
    const { editor, session: window_ } = await startWindow();
    editor.updateBuffer('untitled.md', 'typed on');
    await window_.flushNow();
    expect(backups.get('copy')).toBe('typed');
    await editor.closeTab('untitled.md', { silent: true });
    await window_.flushNow();
    expect([...backups]).toEqual([['copy', 'typed']]);
  });
});
