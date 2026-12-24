import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { WorkspaceFolderInfo } from '../../../shared/ipc-api';
import { NewWorkspaceDialog, nameFromUrl, urlStateOf } from './new-workspace-dialog';
import { WorkspaceService } from './workspace.service';

describe('nameFromUrl / urlStateOf', () => {
  it('names the workspace after the repository, as it is (req-644b)', () => {
    expect(nameFromUrl('https://dev.azure.com/org/p/_git/lariscus')).toBe('lariscus');
    expect(nameFromUrl('git@github.com:owner/nutty-express.git')).toBe('nutty-express');
    expect(nameFromUrl('')).toBe('');
  });

  it('tells a Git URL from other text', () => {
    expect(urlStateOf('')).toBe('none');
    expect(urlStateOf('https://github.com/org/lariscus.git')).toBe('ok');
    expect(urlStateOf('dev.azure.com lariscus')).toBe('bad');
  });
});

describe('NewWorkspaceDialog (req-508b, req-535, req-644b)', () => {
  let fixture: ComponentFixture<NewWorkspaceDialog>;
  let ws: WorkspaceService;
  let folders: Record<string, WorkspaceFolderInfo>;
  const NEW_IN = 'C:\\Users\\me\\Drey';
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string): T | null => root().querySelector<T>(selector);
  const field = <T extends HTMLElement>(name: string): T => q<T>(`[data-field="${name}"]`) as T;
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.componentInstance.idle();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const typeInto = async (input: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  const type = async (name: string, value: string): Promise<void> => typeInto(field<HTMLInputElement>(name), value);
  const blurUrl = async (): Promise<void> => {
    field('url').dispatchEvent(new Event('blur'));
    await settle();
  };
  const createButton = (): HTMLButtonElement => q<HTMLButtonElement>('[data-action="create"]') as HTMLButtonElement;
  const disabled = (): boolean => createButton().getAttribute('aria-disabled') === 'true';
  const location = (): string => field('location').textContent?.trim() ?? '';
  const hint = (name: string): string => q(`[data-hint="${name}"]`)?.textContent?.trim() ?? '';
  const rows = (): HTMLElement[] => Array.from(root().querySelectorAll<HTMLElement>('.drow'));
  const tree = (): string[] => Array.from(root().querySelectorAll<HTMLElement>('[data-section="layout"] .tl')).map((l) => Array.from(l.children).map((c) => c.textContent?.trim() ?? '').filter((t) => t !== '').join(' '));
  const pick = async (action: string, folder: string): Promise<void> => {
    vi.spyOn(ws, 'pickFolder').mockResolvedValueOnce(folder);
    q<HTMLButtonElement>('[data-action="change-location"]')?.click();
    fixture.detectChanges();
    q<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
    await fixture.whenStable();
    await settle();
  };
  const addMenu = async (action: string): Promise<void> => {
    q<HTMLButtonElement>('[data-action="add-repository"]')?.click();
    fixture.detectChanges();
    q<HTMLButtonElement>(`[data-action="${action}"]`)?.click();
    await fixture.whenStable();
    await settle();
  };

  beforeEach(async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [NewWorkspaceDialog] }).compileComponents();
    ws = TestBed.inject(WorkspaceService);
    ws.state.set({ enabled: true, workspaces: [], activeId: null, newWorkspacesIn: NEW_IN });
    folders = {};
    vi.spyOn(ws, 'inspectFolder').mockImplementation((folder) => Promise.resolve(folders[folder] ?? { exists: false, empty: true, repository: false }));
    ws.creating.set(true);
    fixture = TestBed.createComponent(NewWorkspaceDialog);
    await settle();
  });

  it('asks for a name, an icon, a workspace folder and About, then Folders with an open clone field', async () => {
    expect(['icon', 'name', 'location', 'about', 'url'].every((name) => field(name) !== null)).toBe(true);
    expect(q('.dsec')?.textContent?.trim()).toBe('Folders');
    expect(q('label[for^="ws-url-"]')?.textContent?.trim()).toBe('Clone from URL');
    expect(location()).toBe(`${NEW_IN}\\`);
    expect(disabled()).toBe(true);
    await type('name', 'Drey');
    expect(location()).toBe(`${NEW_IN}\\Drey`);
    expect(disabled()).toBe(false);
    expect(q('[data-section="layout"]')).toBeNull();
  });

  it('fills an empty name from a pasted URL, and leaves a typed one alone', async () => {
    await type('url', 'https://github.com/owner/nutty-express.git');
    expect(field<HTMLInputElement>('name').value).toBe('nutty-express');
    await type('name', 'Mine');
    await type('url', 'https://github.com/org/other.git');
    expect(field<HTMLInputElement>('name').value).toBe('Mine');
  });

  it('says which folder a good URL is cloned into, and greys Create for text that is no Git URL', async () => {
    await type('url', 'https://github.com/owner/nutty-express.git');
    expect(hint('url')).toBe('Clones into nutty-express\\nutty-express');
    await type('url', 'github.com lariscus');
    expect(hint('url')).toBe('Not a Git URL');
    expect(field('url').classList.contains('bad')).toBe(true);
    expect(disabled()).toBe(true);
  });

  it('resolves a URL into a row whose folder follows the repository and stays editable', async () => {
    await type('name', 'Nutty Express');
    await type('url', 'https://github.com/owner/nutty-express.git');
    await blurUrl();
    expect(field('url')).toBeNull();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].querySelector('.dn')?.textContent?.trim()).toBe('nutty-express');
    expect(rows()[0].querySelector('.dd')?.textContent?.trim()).toBe('Clone of github.com/owner/nutty-express.git');
    expect(field<HTMLInputElement>('repo-folder').value).toBe('nutty-express');
    expect(tree()).toEqual(['Nutty Express notes, daily notes, chats', 'nutty-express cloned']);
    await type('repo-folder', 'game');
    expect(rows()[0].querySelector('.dn')?.textContent?.trim()).toBe('game');
  });

  it('adds a folder linked where it is, with a Read only switch on its row, and the layout preview (req-703)', async () => {
    await type('name', 'Nutty Express');
    vi.spyOn(ws, 'pickFolder').mockResolvedValueOnce('D:\\code\\engine-tools').mockResolvedValueOnce('D:\\docs\\specs');
    await addMenu('add-folder');
    await addMenu('add-folder');
    const switches = root().querySelectorAll<HTMLButtonElement>('[data-action="read-only"]');
    expect(switches).toHaveLength(2);
    switches[1].click();
    fixture.detectChanges();
    expect(rows().map((r) => r.querySelector('.dd')?.textContent?.trim())).toEqual(['Stays at D:\\code\\engine-tools', 'Read only · stays at D:\\docs\\specs']);
    expect(tree()).toEqual(['Nutty Express notes, daily notes, chats', 'engine-tools linked from D:\\code', 'specs linked from D:\\docs']);
    expect(disabled()).toBe(false);
    vi.spyOn(ws, 'checkRemote').mockResolvedValue({ ok: true });
    const create = vi.spyOn(ws, 'create').mockResolvedValue({ ok: true, id: 'nutty-express' });
    vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    createButton().click();
    await fixture.whenStable();
    expect(create).toHaveBeenCalledWith({
      name: 'Nutty Express',
      mainFolder: `${NEW_IN}\\Nutty Express`,
      folders: ['D:\\code\\engine-tools'],
      readOnlyFolders: ['D:\\docs\\specs'],
    });
  });

  it('greys Create when two clone rows want the same folder', async () => {
    await type('name', 'Game');
    await type('url', 'https://github.com/owner/assets.git');
    await blurUrl();
    await addMenu('clone-url');
    await type('url', 'https://github.com/other/assets.git');
    await blurUrl();
    expect(hint('repo-folder')).toBe('Another folder uses this name');
    expect(disabled()).toBe(true);
  });

  it('knows exactly two ways to add: Clone from URL and Add folder (req-703)', async () => {
    q<HTMLButtonElement>('[data-action="add-repository"]')?.click();
    fixture.detectChanges();
    const items = Array.from(root().querySelectorAll('.add-menu [role="menuitem"]')).map((i) => i.textContent?.trim());
    expect(items).toEqual(['Clone from URL…', 'Add folder…']);
  });

  it('follows the name under a chosen location', async () => {
    await type('name', 'Lariscus');
    await pick('choose-location', 'E:\\projects');
    expect(location()).toBe('E:\\projects\\Lariscus');
  });

  it('greys Create at a workspace folder that is not empty and offers to take the folder as it is', async () => {
    folders['E:\\projects\\Lariscus'] = { exists: true, empty: false, repository: false };
    await type('name', 'Lariscus');
    await pick('choose-location', 'E:\\projects');
    expect(hint('location')).toContain('Folder is not empty');
    expect(disabled()).toBe(true);
    q<HTMLButtonElement>('[data-action="use-as-existing"]')?.click();
    await settle();
    expect(hint('location')).toBe('Existing folder · your files stay as they are');
    expect(disabled()).toBe(false);
  });

  it('takes an existing folder: its name, nothing cloned while the clone field is empty', async () => {
    folders['E:\\projects\\Drey'] = { exists: true, empty: false, repository: true };
    await pick('use-existing', 'E:\\projects\\Drey');
    expect(field<HTMLInputElement>('name').value).toBe('Drey');
    const create = vi.spyOn(ws, 'create').mockResolvedValue({ ok: true, id: 'drey' });
    const check = vi.spyOn(ws, 'checkRemote');
    vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    createButton().click();
    await fixture.whenStable();
    expect(check).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledWith({ name: 'Drey', mainFolder: 'E:\\projects\\Drey', existingFolder: true, folders: [], readOnlyFolders: [] });
  });

  it('opens on a folder Add workspace… found without a workspace, taken as the existing folder (req-771)', async () => {
    folders['E:\\notes\\Elsewhere'] = { exists: true, empty: false, repository: false };
    ws.creatingFolder.set('E:\\notes\\Elsewhere');
    fixture.detectChanges();
    await fixture.whenStable();
    await settle();
    expect(field<HTMLInputElement>('name').value).toBe('Elsewhere');
    expect(ws.creatingFolder()).toBeNull();
  });

  it('inside an existing folder, a clone row whose folder is already there and not empty blocks Create', async () => {
    folders['E:\\projects\\Drey'] = { exists: true, empty: false, repository: false };
    folders['E:\\projects\\Drey\\assets'] = { exists: true, empty: false, repository: false };
    await pick('use-existing', 'E:\\projects\\Drey');
    await type('url', 'https://github.com/owner/assets.git');
    await blurUrl();
    expect(hint('repo-folder')).toBe('Folder is not empty');
    expect(disabled()).toBe(true);
  });

  it('offers Open workspace for a folder that already holds one, its fields greyed', async () => {
    folders['E:\\projects\\Lariscus'] = { exists: true, empty: false, repository: false, workspace: { name: 'Lariscus', icon: '🐿️', purpose: 'Planning.' } };
    await pick('use-existing', 'E:\\projects\\Lariscus');
    expect(hint('location')).toBe('Contains the workspace Lariscus');
    expect(createButton().textContent?.trim()).toBe('Open workspace');
    expect(field<HTMLInputElement>('name').disabled).toBe(true);
    expect(field<HTMLTextAreaElement>('about').value).toBe('Planning.');
    expect(q('[data-section="repositories"]')).toBeNull();
    const open = vi.spyOn(ws, 'openFolder').mockResolvedValue({ ok: true, id: 'lariscus' });
    const switchTo = vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    createButton().click();
    await fixture.whenStable();
    expect(open).toHaveBeenCalledWith('E:\\projects\\Lariscus');
    expect(switchTo).toHaveBeenCalledWith('lariscus', true);
  });

  it('checks each URL first and keeps git’s line on its reopened row when it fails', async () => {
    const create = vi.spyOn(ws, 'create');
    vi.spyOn(ws, 'checkRemote').mockResolvedValue({ ok: false, detail: 'fatal: repository not found' });
    await type('url', 'https://github.com/org/larsicus.git');
    await blurUrl();
    createButton().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(q('[data-error="remote"]')?.textContent).toContain('fatal: repository not found');
    expect(field<HTMLInputElement>('url').classList.contains('bad')).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(ws.creating()).toBe(true);
  });

  it('creates with About and two clone rows, each into its folder, then switches', async () => {
    vi.spyOn(ws, 'checkRemote').mockResolvedValue({ ok: true });
    const create = vi.spyOn(ws, 'create').mockResolvedValue({ ok: true, id: 'lariscus' });
    const switchTo = vi.spyOn(ws, 'switchTo').mockResolvedValue(undefined);
    await type('url', 'https://github.com/org/lariscus.git');
    await blurUrl();
    await typeInto(field<HTMLTextAreaElement>('about'), 'Planning.');
    await addMenu('clone-url');
    await type('url', 'https://github.com/org/lariscus-docs.git');
    createButton().click();
    await fixture.whenStable();
    expect(create).toHaveBeenCalledWith({
      name: 'lariscus',
      purpose: 'Planning.',
      mainFolder: `${NEW_IN}\\lariscus`,
      clones: [
        { url: 'https://github.com/org/lariscus.git', folder: 'lariscus' },
        { url: 'https://github.com/org/lariscus-docs.git', folder: 'lariscus-docs' },
      ],
      folders: [],
      readOnlyFolders: [],
    });
    expect(switchTo).toHaveBeenCalledWith('lariscus', true);
    expect(ws.creating()).toBe(false);
  });

  it('Escape closes an open menu first, then the dialog', async () => {
    q<HTMLButtonElement>('[data-action="add-repository"]')?.click();
    fixture.detectChanges();
    const dialog = q('[role="dialog"]') as HTMLElement;
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(q('.add-menu')).toBeNull();
    expect(ws.creating()).toBe(true);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(ws.creating()).toBe(false);
  });

  it('Enter in Name creates; About keeps Enter for a new line', async () => {
    const create = vi.spyOn(ws, 'create').mockResolvedValue({ ok: false, error: 'x' });
    await type('name', 'Drey');
    field('about').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(create).not.toHaveBeenCalled();
    field('name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
    expect(create).toHaveBeenCalledTimes(1);
  });
});
