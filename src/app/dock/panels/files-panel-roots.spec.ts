import { TestBed, ComponentFixture } from '@angular/core/testing';
import type { DreyApi, VaultFileEntry, VaultStatus, WorkspaceState } from '../../../../shared/ipc-api';
import { VaultService } from '../../vault';
import { FilesRootItemsService } from '../../services/files-root-items.service';
import { WidgetRegistryService } from '../widget-registry.service';
import { FilesPanel } from './files-panel';

/**
 * req-605:
 * under a workspace the main folder has no root row -- its tree hangs under
 * the panel head, the other sources keep theirs.
 */

const MAIN = 'main';
const REPO = 'repo';

function entry(relativePath: string, children?: VaultFileEntry[]): VaultFileEntry {
  const name = relativePath.split('/').pop() ?? relativePath;
  return children
    ? { name, relativePath, type: 'directory', children }
    : { name, relativePath, type: 'file' };
}

const TREES: Record<string, VaultFileEntry[]> = {
  [MAIN]: [entry('daily', [entry('daily/2026-11-26.md')]), entry('Ideas.md')],
  [REPO]: [entry('src', [entry('src/main.ts')]), entry('README.md')],
};

function workspaceState(mainExists: boolean): WorkspaceState {
  const source = (name: string, kind: 'main' | 'repository', vaultId: string, exists: boolean) => ({
    name,
    kind,
    path: `E:/ws/${name}`,
    written: kind === 'main' ? '.' : name,
    exists,
    located: false,
    vaultId,
  });
  return {
    enabled: true,
    activeId: 'sb',
    newWorkspacesIn: 'E:/ws',
    workspaces: [
      {
        id: 'sb',
        name: 'Nutty-Express',
        color: '',
        icon: '',
        mainFolder: 'E:/ws/Nutty-Express',
        definitionIn: 'main',
        definitionFile: 'E:/ws/Nutty-Express/.drey/workspace.md',
        ticketStore: 'E:/ws/Nutty-Express/.drey/tickets',
        active: true,
        exists: mainExists,
        purpose: '',
        sources: [
          source('Nutty-Express', 'main', MAIN, mainExists),
          source('nutty-express', 'repository', REPO, true),
        ],
        noteFolders: {},
        problems: [],
      },
    ],
  };
}

const renameEntry = vi.fn((_from: string, to: string, _fromId?: string, _toId?: string) =>
  Promise.resolve({ ok: true as const, path: to }),
);
const createDirectory = vi.fn((_path: string, _vaultId?: string) => Promise.resolve('x'));

function api(mainExists: boolean, plain = false): Partial<DreyApi> {
  const vaults: VaultStatus[] = [
    { id: MAIN, name: 'Nutty-Express', path: 'E:/ws/Nutty-Express', exists: mainExists, active: true },
    { id: REPO, name: 'nutty-express', path: 'E:/ws/Nutty-Express/nutty-express', exists: true, active: false },
  ];
  return {
    getActiveVault: () => Promise.resolve('E:/ws/Nutty-Express'),
    getActiveVaultId: () => Promise.resolve(MAIN),
    listVaults: () => Promise.resolve(vaults),
    listVaultFiles: (vaultId?: string) =>
      Promise.resolve(vaultId === MAIN && !mainExists ? [] : (TREES[vaultId ?? MAIN] ?? [])),
    getWorkspaces: () =>
      Promise.resolve(
        plain
          ? { enabled: false, activeId: null, newWorkspacesIn: 'E:/ws', workspaces: [] }
          : workspaceState(mainExists),
      ),
    createVaultDirectory: createDirectory,
    renameVaultEntry: renameEntry,
  };
}

type RootsHost = {
  toggleAllFolders(): void;
  allFoldersExpanded(): boolean;
  vaultMenu(): { vault: VaultStatus } | null;
  menu(): { vaultId: string; dir: string; entry: VaultFileEntry | null } | null;
  onTreeAreaMenu(event: MouseEvent): void;
  startCreate(kind: 'file' | 'directory'): void;
  startVaultCreate(kind: 'file' | 'directory'): void;
  openVaultMenu(event: MouseEvent, vault: VaultStatus): void;
  onFileDragStart(event: DragEvent, vaultId: string, entry: VaultFileEntry): void;
};

describe('FilesPanel workspace roots (req-605)', () => {
  let fixture: ComponentFixture<FilesPanel>;

  async function mount(mainExists = true, plain = false): Promise<void> {
    createDirectory.mockClear();
    renameEntry.mockClear();
    window.dreyApi = api(mainExists, plain) as DreyApi;
    await TestBed.configureTestingModule({ imports: [FilesPanel] }).compileComponents();
    fixture = TestBed.createComponent(FilesPanel);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rootNames()).toEqual(plain ? ['Nutty-Express', 'nutty-express'] : ['nutty-express']);
    });
  }

  it("draws a plugin's item on a repository's row in place of the branch, and hands it the click", async () => {
    await mount();
    const row = (): HTMLElement => host().querySelector<HTMLElement>('.node.vault-row')!;
    expect(row().querySelector('.src-meta')).not.toBeNull();
    expect(row().querySelector('.root-item')).toBeNull();
    const open = vi.fn();
    const items = TestBed.inject(FilesRootItemsService);
    items.set('git', REPO, { icon: 'git-branch', text: 'topic', detail: '↑2', title: 'Switch branch', open });
    fixture.detectChanges();
    const item = row().querySelector<HTMLElement>('.root-item')!;
    expect(row().querySelectorAll('.src-meta')).toHaveLength(1);
    expect([...item.querySelectorAll('span')].map((part) => part.textContent)).toEqual(['topic', '↑2']);
    const before = rowNames();
    item.click();
    fixture.detectChanges();
    expect(open).toHaveBeenCalledWith(item);
    expect(rowNames()).toEqual(before);
    items.clear('git');
    fixture.detectChanges();
    expect(row().querySelector('.root-item')).toBeNull();
  });

  function rightClickEmptyArea(): RootsHost {
    const area = host().querySelector<HTMLElement>('.tree-scroll')!;
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.onTreeAreaMenu({ target: area, currentTarget: area, clientX: 10, clientY: 10, preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent);
    return comp;
  }

  async function createFolderFromMenu(comp: RootsHost, name: string): Promise<void> {
    expect(comp.menu()).toMatchObject({ vaultId: MAIN, dir: '', entry: null });
    fixture.detectChanges();
    const labels = [...host().querySelectorAll('.ctx-menu button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual(expect.arrayContaining(['New file', 'New folder']));
    comp.startCreate('directory');
    fixture.detectChanges();
    const input = host().querySelector<HTMLInputElement>('input.create-input')!;
    expect(input.getAttribute('aria-label')).toBe('New folder');
    input.value = name;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(createDirectory).toHaveBeenCalledWith(name, MAIN));
  }

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function rootNames(): string[] {
    return [...host().querySelectorAll('.node.vault-row .node-name')].map((n) => n.textContent?.trim() ?? '');
  }

  function rowNames(): string[] {
    return [...host().querySelectorAll('.node .node-name')].map((n) => n.textContent?.trim() ?? '');
  }

  afterEach(() => {
    fixture.nativeElement.remove();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('draws the main folder without a root row, its tree first, the repository as a root after it', async () => {
    await mount();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(rowNames()).toEqual(['daily', 'Ideas.md', 'nutty-express', 'src', 'README.md']);
    });
    expect(host().querySelector('.tree-scroll')?.classList.contains('headless')).toBe(true);
    // The main tree's top level sits at the roots' inset: one indent step higher.
    const daily = host().querySelector<HTMLElement>('.node.folder');
    expect(daily?.style.paddingLeft).toBe('4px');
  });

  it('puts the main folder menu on the panel head', async () => {
    await mount();
    const registry = TestBed.inject(WidgetRegistryService);
    expect(registry.headerMenuOf('files').map((e) => e.label)).toEqual([
      'New file',
      'New folder',
      'Open in File Explorer',
      'Refresh',
      'Choose a notes folder…',
      'Manage workspaces…',
    ]);
  });

  it('a right-click on the empty area creates a folder in the headless main folder (req-683)', async () => {
    await mount();
    await createFolderFromMenu(rightClickEmptyArea(), 'Notes');
  });

  it('a right-click on the empty area creates a folder in a plain vault that has a header row (req-683)', async () => {
    await mount(true, true);
    const comp = rightClickEmptyArea();
    expect(comp.menu()?.vaultId).toBe(MAIN);
    comp.startCreate('directory');
    fixture.detectChanges();
    // The input row sits under the vault's header row.
    const head = host().querySelector('.node.vault-row')!;
    expect(head.nextElementSibling?.querySelector('input.create-input')).not.toBeNull();
    await createFolderFromMenu(rightClickEmptyArea(), 'Notes');
  });

  it('collapse all folds the repository root too, expand all opens it again', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.toggleAllFolders();
    fixture.detectChanges();
    expect(comp.allFoldersExpanded()).toBe(true);
    expect(rowNames()).toContain('main.ts');
    comp.toggleAllFolders();
    fixture.detectChanges();
    expect(rowNames()).toEqual(['daily', 'Ideas.md', 'nutty-express']);
  });

  it('shows one Locate… row when the main folder is not on this device', async () => {
    await mount(false);
    const missing = host().querySelector('[data-main="missing"]');
    expect(missing?.textContent).toContain('Not on this device');
    expect(missing?.textContent).toContain('Locate…');
  });

  /** jsdom has no DragEvent: a plain event carrying the one field the handlers read. */
  function dragOn(el: Element, type: 'dragover' | 'drop' | 'dragleave'): Event {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { dropEffect: 'none' } });
    el.dispatchEvent(event);
    return event;
  }

  it('the strip under the tree takes a file from a subfolder into the top level, highlighted like a folder (req-772)', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    const file = entry('daily/2026-11-26.md');
    comp.onFileDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } } as unknown as DragEvent, MAIN, file);
    const tail = host().querySelector<HTMLElement>('.tree-scroll > .tree-tail')!;
    expect(tail).not.toBeNull();
    // It is the tree's last child, so a long tree that scrolls still ends in it.
    expect(host().querySelector('.tree-scroll')?.lastElementChild).toBe(tail);

    expect(dragOn(tail, 'dragover').defaultPrevented).toBe(true);
    fixture.detectChanges();
    expect(tail.classList.contains('drop-target')).toBe(true);

    dragOn(tail, 'drop');
    await vi.waitFor(() => expect(renameEntry).toHaveBeenCalledWith('daily/2026-11-26.md', '2026-11-26.md', MAIN, MAIN));
    fixture.detectChanges();
    expect(tail.classList.contains('drop-target')).toBe(false);
  });

  it('a file already at the top level is refused by the strip (no highlight, no move)', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.onFileDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } } as unknown as DragEvent, MAIN, entry('Ideas.md'));
    const tail = host().querySelector<HTMLElement>('.tree-tail')!;
    expect(dragOn(tail, 'dragover').defaultPrevented).toBe(false);
    dragOn(tail, 'drop');
    expect(renameEntry).not.toHaveBeenCalled();
  });

  it('the menu of the main folder on the head starts with New file and New folder and creates at the top level (req-772)', async () => {
    await mount();
    const registry = TestBed.inject(WidgetRegistryService);
    const entries = registry.headerMenuOf('files');
    expect(entries.slice(0, 2).map((e) => e.label)).toEqual(['New file', 'New folder']);
    entries[1].run();
    fixture.detectChanges();
    const input = host().querySelector<HTMLInputElement>('input.create-input')!;
    expect(input.getAttribute('aria-label')).toBe('New folder');
    input.value = 'Plans';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(createDirectory).toHaveBeenCalledWith('Plans', MAIN));
  });

  it('the menu of a root row offers New file and New folder, creating at that root (req-772)', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    const repo = { id: REPO, name: 'nutty-express', path: 'E:/ws/Nutty-Express/nutty-express', exists: true, active: false };
    comp.openVaultMenu({ target: null, clientX: 1, clientY: 1, preventDefault() {}, stopPropagation() {} } as unknown as MouseEvent, repo);
    fixture.detectChanges();
    const labels = [...host().querySelectorAll('.ctx-menu button')].map((b) => b.textContent?.trim());
    expect(labels.slice(0, 2)).toEqual(['New file', 'New folder']);
    comp.startVaultCreate('directory');
    fixture.detectChanges();
    const input = host().querySelector<HTMLInputElement>('input.create-input')!;
    input.value = 'docs';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(createDirectory).toHaveBeenCalledWith('docs', REPO));
  });

  it('the panel head no longer carries a + for a new file (req-772)', async () => {
    await mount();
    expect(host().querySelector('[aria-label="New file"].hdr-btn')).toBeNull();
    expect((fixture.componentInstance as unknown as { onNewFile?: unknown }).onNewFile).toBeUndefined();
  });

  function headDrag(): { over(e: DragEvent): void; leave(e: DragEvent): void; drop(e: DragEvent): void; hover(): boolean } {
    return TestBed.inject(WidgetRegistryService).headerDropOf('files')!;
  }

  function fakeDrag(): { event: DragEvent; prevented(): boolean } {
    let prevented = false;
    const event = {
      dataTransfer: { dropEffect: 'none' },
      preventDefault: () => (prevented = true),
      stopPropagation: () => undefined,
    } as unknown as DragEvent;
    return { event, prevented: () => prevented };
  }

  it('the panel head takes a file from a subfolder into the top level of the main folder, highlighted while over it (req-772)', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.onFileDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } } as unknown as DragEvent, MAIN, entry('daily/2026-11-26.md'));
    const head = headDrag();
    expect(head.hover()).toBe(false);
    const over = fakeDrag();
    head.over(over.event);
    expect(over.prevented()).toBe(true);
    expect(head.hover()).toBe(true);
    head.leave(fakeDrag().event);
    expect(head.hover()).toBe(false);
    head.over(fakeDrag().event);
    head.drop(fakeDrag().event);
    await vi.waitFor(() => expect(renameEntry).toHaveBeenCalledWith('daily/2026-11-26.md', '2026-11-26.md', MAIN, MAIN));
    expect(head.hover()).toBe(false);
  });

  it('the panel head refuses a file already at the top level: no-drop, no highlight, no move (req-772)', async () => {
    await mount();
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.onFileDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } } as unknown as DragEvent, MAIN, entry('Ideas.md'));
    const over = fakeDrag();
    headDrag().over(over.event);
    expect(over.prevented()).toBe(false);
    expect(headDrag().hover()).toBe(false);
    headDrag().drop(fakeDrag().event);
    expect(renameEntry).not.toHaveBeenCalled();
  });

  it('where a plain vault has its own header row the head takes no drop (req-772)', async () => {
    await mount(true, true);
    const comp = fixture.componentInstance as unknown as RootsHost;
    comp.onFileDragStart({ dataTransfer: { setData() {}, effectAllowed: '' } } as unknown as DragEvent, MAIN, entry('daily/2026-11-26.md'));
    const over = fakeDrag();
    headDrag().over(over.event);
    expect(over.prevented()).toBe(false);
    expect(headDrag().hover()).toBe(false);
  });

  it('says which folder could not be read and what Git ignores', async () => {
    const before = TREES[MAIN]!;
    TREES[MAIN] = [{ ...entry('shut', []), unreadable: true }, { ...entry('node_modules', []), ignored: true }];
    await mount();
    TREES[MAIN] = before;
    const row = (name: string): HTMLElement => [...host().querySelectorAll<HTMLElement>('.node.folder')].find((el) => el.textContent?.includes(name))!;
    expect(row('shut').querySelector('.read-tag')?.textContent).toBe('Could not be read');
    expect(row('shut').querySelector('.count')).toBeNull();
    expect(row('node_modules').title).toContain('Ignored by Git');
  });

  it('does not show a main folder that cannot be read as an empty one', async () => {
    await mount();
    window.dreyApi!.listVaultFiles = () => Promise.reject(new Error('EPERM'));
    await TestBed.inject(VaultService).reloadTree(MAIN);
    fixture.detectChanges();
    expect(host().querySelector('[data-main="unread"]')?.textContent).toBe('Could not be read');
    expect(rowNames()).toContain('Ideas.md');
  });
});
