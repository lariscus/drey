import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { DreyApi, VaultFileEntry, VaultStatus, WorkspaceState, WorkspaceView } from '../../../../shared/ipc-api';
import { applyPiaChange, type PiaAccess } from '../../../../packages/workspace/src/pia-access';
import { WorkspaceService } from '../../workspace';
import { PanelFrame } from '../panel-frame';
import { WidgetRegistryService } from '../widget-registry.service';
import { FilesPanel } from './files-panel';
import { FolderPrivacyService } from './folder-privacy.service';

/** The notes folder on top of *Files*, the open project below it (ADR-0149). */

const file = (relativePath: string): VaultFileEntry => ({ name: relativePath.split('/').pop()!, relativePath, type: 'file' });
const TREES: Record<string, VaultFileEntry[]> = {
  notes: [{ name: 'daily', relativePath: 'daily', type: 'directory', children: [file('daily/2026-12-24.md')] }, file('Inbox.md')],
  main: [file('plan.md')],
  repo: [file('README.md')],
};
const vault = (id: string, more: Partial<VaultStatus> = {}): VaultStatus => ({ id, name: id, path: `E:/${id}`, exists: true, active: false, ...more });
const source = (vaultId: string, kind: string, name = vaultId) => ({ name, kind, path: `E:/${vaultId}`, written: '.', exists: true, located: false, vaultId });
const view = (id: string, sources: unknown[], more: Partial<WorkspaceView> = {}): WorkspaceView =>
  ({ id, name: id, color: '', icon: '', mainFolder: `E:/${id}`, active: false, exists: true, purpose: '', definitionIn: 'main', noteFolders: {}, problems: [], sources, ...more }) as unknown as WorkspaceView;

const PROJECT = view('Kitchen planner', [source('main', 'main'), source('repo', 'repository')], { active: true });
const NOTES = view('n', [source('notes', 'main')], { notes: 'only' });

describe('the notes folder in Files', () => {
  let fixture: ComponentFixture<FilesPanel>;
  const setNotesFolder = vi.fn();
  const updateWorkspace = vi.fn();

  async function mount(state: Partial<WorkspaceState>, vaults: VaultStatus[]): Promise<void> {
    const whole = { enabled: true, workspaces: [PROJECT], activeId: PROJECT.id, newWorkspacesIn: '', ...state };
    window.dreyApi = {
      getActiveVault: () => Promise.resolve('E:/main'),
      getActiveVaultId: () => Promise.resolve(vaults.find((v) => v.active)?.id ?? null),
      listVaults: () => Promise.resolve(vaults),
      listVaultFiles: (id: string) => Promise.resolve(TREES[id] ?? []),
      getWorkspaces: () => Promise.resolve(whole),
      pickWorkspaceFolder: () => Promise.resolve('E:/notes'),
      setNotesFolder,
      updateWorkspace,
    } as unknown as DreyApi;
    await TestBed.configureTestingModule({ imports: [FilesPanel] }).compileComponents();
    await TestBed.inject(WorkspaceService).ready;
    fixture = TestBed.createComponent(FilesPanel);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rows(host()).length).toBeGreaterThan(1);
    });
  }
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    fixture.nativeElement.remove();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const rows = (part: Element | null): string[] => [...(part?.querySelectorAll('.node .node-name') ?? [])].map((n) => n.textContent?.trim() ?? '');
  const notesPart = (): Element | null => host().querySelector('[data-files="notes"]');
  const projectPart = (): Element | null => host().querySelector('.tree-scroll');
  const title = (): string | null | undefined => TestBed.inject(WidgetRegistryService).titleOf('files');
  const BESIDE = [vault('main', { active: true, kind: 'main' }), vault('repo'), vault('notes', { notes: true })];

  it('stands on top as *Notes*, the project with its switcher below', async () => {
    await mount({ notes: NOTES }, BESIDE);
    expect(rows(notesPart())).toEqual(['Notes', 'daily', 'Inbox.md']);
    expect(host().querySelector('.project-head .project-name')?.textContent).toBe('Kitchen planner');
    expect(rows(projectPart())).toEqual(['plan.md', 'repo', 'README.md']);
    expect(title()).toBe('Files');
  });

  it('folds the project alone, and the notes stay', async () => {
    await mount({ notes: NOTES }, BESIDE);
    host().querySelector<HTMLButtonElement>('.project-fold')!.click();
    fixture.detectChanges();
    expect(projectPart()).toBeNull();
    expect(rows(notesPart())).toEqual(['Notes', 'daily', 'Inbox.md']);
  });

  it('shows a folder of the project that is the notes folder once, in Notes', async () => {
    await mount({ notes: view(PROJECT.id, PROJECT.sources as unknown[], { notes: 'also' }) }, [vault('main', { active: true, notes: true }), vault('repo')]);
    expect(rows(notesPart())).toEqual(['Notes', 'plan.md']);
    expect(rows(projectPart())).toEqual(['repo', 'README.md']);
  });

  it('looks as before without one, with a quiet way to choose it that says why a folder cannot be it', async () => {
    await mount({}, BESIDE.slice(0, 2));
    expect(notesPart()).toBeNull();
    expect(host().querySelector('.project-head')).toBeNull();
    expect(title()).toBe('Kitchen planner');
    setNotesFolder.mockRejectedValue(new Error("Error invoking remote method 'x': Error: This folder does not exist."));
    const ws = TestBed.inject(WorkspaceService);
    expect(await ws.setNotesFolder('E:/gone')).toBe('This folder does not exist.');
    const choose = vi.spyOn(ws, 'chooseNotesFolder').mockResolvedValue();
    TestBed.inject(WidgetRegistryService).headerMenuOf('files').find((entry) => entry.label.startsWith('Choose a notes'))!.run();
    expect(choose).toHaveBeenCalledOnce();
  });

  it.each([
    { notes: undefined, vaults: BESIDE.slice(0, 2), head: true },
    { notes: NOTES, vaults: BESIDE, head: false },
  ])('lists the workspaces and makes a new one from the panel’s head where no project head does: $head', async ({ notes, vaults, head }) => {
    await mount(notes === undefined ? {} : { notes }, vaults);
    const frame = TestBed.createComponent(PanelFrame);
    frame.componentRef.setInput('panelId', 'files');
    frame.detectChanges();
    const bar = (frame.nativeElement as HTMLElement).querySelector('.head')!;
    const button = bar.querySelector<HTMLButtonElement>('[data-project-switcher]');
    expect(button?.textContent?.includes('Kitchen planner') ?? false).toBe(head);
    expect(bar.querySelector('.title')?.textContent).toBe(head ? undefined : 'Files');
    expect(host().querySelector('[data-project-switcher]') === null).toBe(head);
    if (button !== null) {
      button.click();
      frame.detectChanges();
      bar.querySelector('.ws-menu')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      frame.detectChanges();
      expect(bar.parentElement!.querySelectorAll('.ctx-menu')).toHaveLength(1);
      [...bar.querySelectorAll<HTMLButtonElement>('.ws-menu [role="menuitem"]')].find((entry) => entry.textContent?.includes('New workspace'))!.click();
      expect(TestBed.inject(WorkspaceService).creating()).toBe(true);
    }
  });

  it('marks private in the notes folder’s own workspace, and shows the open project’s mark there too', async () => {
    const local: PiaAccess = applyPiaChange({ default: 'ask', sources: {}, folders: {} } as unknown as PiaAccess, { op: 'set', list: 'folders', key: 'notes/daily', state: 'local' });
    const holding = view('Kitchen planner', [source('main', 'main'), source('notes', 'folder')], { active: true, pia: local });
    updateWorkspace.mockResolvedValue({ enabled: true, workspaces: [PROJECT], notes: NOTES, activeId: PROJECT.id, newWorkspacesIn: '' });
    await mount({ workspaces: [holding], notes: NOTES }, BESIDE);
    const privacy = TestBed.inject(FolderPrivacyService);
    expect(privacy.isPrivate('notes', 'daily')).toBe(true);
    expect(privacy.actionFor('notes', 'daily')).toBe('unmark');
    await privacy.apply('unmark', 'notes', 'daily');
    expect(updateWorkspace).toHaveBeenLastCalledWith('Kitchen planner', { piaChange: expect.objectContaining({ op: 'remove', key: 'notes/daily' }) as unknown });
    await privacy.apply('mark', 'notes', 'letters');
    expect(updateWorkspace).toHaveBeenLastCalledWith('n', { piaChange: expect.objectContaining({ op: 'set', key: 'main/letters', state: 'local' }) as unknown });
  });
});
