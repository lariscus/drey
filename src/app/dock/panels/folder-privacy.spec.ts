import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { DreyApi, VaultFileEntry, WorkspacePatch, WorkspaceState, WorkspaceView } from '../../../../shared/ipc-api';
import { PIA_ACCESS_INITIAL, applyPiaChange, type PiaAccess } from '../../../../packages/workspace/src/pia-access';
import { applyForeignChange } from '../../../../packages/workspace/src/foreign-marks';
import { ToastService } from '../../states';
import { WorkspaceService } from '../../workspace';
import { FilesPanel } from './files-panel';
import { FolderPrivacyService } from './folder-privacy.service';

const MAIN = 'v-main';

const TREE: VaultFileEntry[] = [
  {
    name: 'journal',
    relativePath: 'journal',
    type: 'directory',
    children: [{ name: 'money', relativePath: 'journal/money', type: 'directory', children: [] }],
  },
  { name: 'a.md', relativePath: 'a.md', type: 'file' },
];

function view(pia?: PiaAccess, problems: string[] = []): WorkspaceView {
  return {
    id: 'w',
    name: 'W',
    active: true,
    problems,
    sources: [{ name: 'W', kind: 'main', path: 'E:/w', written: '.', exists: true, located: true, vaultId: MAIN }],
    ...(pia === undefined ? {} : { pia }),
  } as unknown as WorkspaceView;
}

const state = (workspace: WorkspaceView): WorkspaceState => ({ activeId: 'w', workspaces: [workspace] }) as unknown as WorkspaceState;

describe('the Private list from the Files panel', () => {
  let stored: PiaAccess = PIA_ACCESS_INITIAL;
  let foreign: readonly string[] = [];
  const updateWorkspace = vi.fn((_id: string, patch: WorkspacePatch) => {
    stored = patch.piaChange === undefined ? stored : applyPiaChange(stored, patch.piaChange);
    foreign = patch.foreignChange === undefined ? foreign : applyForeignChange(foreign, patch.foreignChange);
    return Promise.resolve(state({ ...view(stored), foreign }));
  });
  const getWorkspaces = vi.fn(() => Promise.resolve(state(view(stored))));
  let fixture: ComponentFixture<FilesPanel>;

  async function mount(pia?: PiaAccess, problems: string[] = []): Promise<void> {
    updateWorkspace.mockClear();
    stored = pia ?? PIA_ACCESS_INITIAL;
    foreign = [];
    window.dreyApi = {
      getActiveVault: () => Promise.resolve('E:/w'),
      getActiveVaultId: () => Promise.resolve(MAIN),
      listVaults: () => Promise.resolve([{ id: MAIN, name: 'W', path: 'E:/w', exists: true, active: true }]),
      listVaultFiles: () => Promise.resolve(TREE),
      getWorkspaces: problems.length === 0 ? getWorkspaces : () => Promise.resolve(state(view(pia, problems))),
      updateWorkspace,
    } as unknown as DreyApi;
    await TestBed.configureTestingModule({ imports: [FilesPanel] }).compileComponents();
    await TestBed.inject(WorkspaceService).ready;
    fixture = TestBed.createComponent(FilesPanel);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(row('journal')).toBeDefined();
    });
  }

  afterEach(() => {
    fixture.nativeElement.remove();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function row(name: string): HTMLElement | undefined {
    return [...host().querySelectorAll<HTMLElement>('button.node')].find((el) => el.querySelector('.node-name, .named-text')?.textContent?.trim() === name);
  }

  function menuOn(name: string): string | undefined {
    row(name)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    return host().querySelector('.ctx-menu [data-action="private"]')?.textContent?.trim();
  }

  function choose(): void {
    host().querySelector<HTMLButtonElement>('.ctx-menu [data-action="private"]')!.click();
    fixture.detectChanges();
  }

  it('marks a folder through the workspace update, shows the mark, and takes it off again', async () => {
    await mount();
    expect(host().querySelector('.private-mark')).toBeNull();
    expect(menuOn('journal')).toBe('Mark private');
    choose();
    await vi.waitFor(() => expect(updateWorkspace).toHaveBeenCalledWith('w', { piaChange: { op: 'set', list: 'folders', key: 'main/journal', state: 'local', guarded: true } }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(row('journal')!.querySelector('.private-mark')?.getAttribute('aria-label')).toBe('Private');
    });

    expect(menuOn('journal')).toBe('Unmark private');
    choose();
    await vi.waitFor(() => expect(updateWorkspace).toHaveBeenLastCalledWith('w', { piaChange: { op: 'remove', list: 'folders', key: 'main/journal', guarded: true } }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host().querySelector('.private-mark')).toBeNull();
    });
  });

  it('marks a folder as text from others beside the Private list, shows it, and takes it off again', async () => {
    await mount({ default: 'ask', folders: { 'main/journal': 'local' } });
    const entry = (): HTMLButtonElement | null => host().querySelector('.ctx-menu [data-action="foreign"]');
    menuOn('journal');
    expect(entry()!.textContent!.trim()).toBe('Mark as text from others');
    entry()!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect([...row('journal')!.querySelectorAll('.private-mark')].map((mark) => mark.getAttribute('aria-label'))).toEqual(['Private', 'Text from others']);
    });
    expect(TestBed.inject(FolderPrivacyService).foreignActionFor(MAIN, 'journal/money')).toBeNull();
    menuOn('journal');
    expect(entry()!.textContent!.trim()).toBe('Unmark as text from others');
    entry()!.click();
    await vi.waitFor(() => expect(updateWorkspace.mock.calls).toEqual([
      ['w', { foreignChange: { key: 'main/journal', on: true } }],
      ['w', { foreignChange: { key: 'main/journal', on: false } }],
    ]));
  });

  it('says so and reads the state again when the change is not made', async () => {
    await mount();
    updateWorkspace.mockRejectedValueOnce(new Error('cannot be read'));
    getWorkspaces.mockClear();
    expect(menuOn('journal')).toBe('Mark private');
    choose();
    await vi.waitFor(() => expect(TestBed.inject(ToastService).current()?.text).toBe('Not changed. Check the workspace file.'));
    expect(TestBed.inject(ToastService).current()?.kind).toBe('error');
    expect(getWorkspaces).toHaveBeenCalled();
  });

  it('offers nothing on a file', async () => {
    await mount();
    expect(menuOn('a.md')).toBeUndefined();
  });

  it.each(['open', 'none'] as const)('offers nothing on a folder with its own rule %s', async (own) => {
    await mount({ default: 'ask', folders: { 'main/journal': own } });
    expect(menuOn('journal')).toBeUndefined();
  });

  it('knows its rule whatever the case it is written in, and removes that very key', async () => {
    await mount({ default: 'ask', folders: { 'main/Journal': 'local' } });
    expect(menuOn('journal')).toBe('Unmark private');
    choose();
    await vi.waitFor(() => expect(updateWorkspace).toHaveBeenCalledWith('w', { piaChange: { op: 'remove', list: 'folders', key: 'main/Journal', guarded: true } }));
  });

  it.each([
    ['Private parent', { default: 'ask', folders: { 'main/journal': 'local' } }],
    ['Deny parent', { default: 'ask', folders: { 'main/journal': 'none' } }],
    ['Private source', { default: 'ask', sources: { main: 'local' } }],
    ['Deny default', { default: 'none' }],
  ] as const)('offers nothing and marks nothing below a %s', async (_name, pia) => {
    await mount(pia);
    const privacy = TestBed.inject(FolderPrivacyService);
    expect(privacy.actionFor(MAIN, 'journal/money')).toBeNull();
    expect(privacy.isPrivate(MAIN, 'journal/money')).toBe(false);
  });

  it('offers to mark below an Allow folder', async () => {
    await mount({ default: 'ask', folders: { 'main/journal': 'open' } });
    expect(TestBed.inject(FolderPrivacyService).actionFor(MAIN, 'journal/money')).toBe('mark');
  });

  it('offers nothing while the lists cannot be read, and nothing outside the workspace', async () => {
    await mount(undefined, ['"pia.folders: x" names no folder inside a source; the rule is left out.']);
    expect(menuOn('journal')).toBeUndefined();
    expect(TestBed.inject(FolderPrivacyService).actionFor('elsewhere', 'journal')).toBeNull();
  });
});
