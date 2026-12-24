import { TestBed } from '@angular/core/testing';
import type { DreyApi, VaultChangedPush } from '../../../shared/ipc-api';
import { DocDiskSyncService } from './doc-disk-sync.service';
import { EditorService } from './editor.service';

/** What happens to an open tab when its file is moved, or its links are rewritten, behind the editor's back. */
describe('tabs of moved and relinked files', () => {
  let editor: EditorService;
  let files: Record<string, string>;
  let push: (change: VaultChangedPush) => void;

  beforeEach(() => {
    files = { 'a.md': 'text\n', 'b/a.md': 'text\n', 'c.md': 'other\n' };
    const listeners: ((change: VaultChangedPush) => void)[] = [];
    push = (change) => listeners.forEach((listener) => listener(change));
    window.dreyApi = {
      readVaultFile: (path: string) =>
        path in files ? Promise.resolve({ content: files[path], modifiedMs: 1 }) : Promise.reject(new Error('ENOENT')),
      onVaultChanged: (listener: (change: VaultChangedPush) => void) => {
        listeners.push(listener);
        return () => undefined;
      },
    } as unknown as DreyApi;
    editor = TestBed.inject(EditorService);
    TestBed.inject(DocDiskSyncService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  const move = (over: Partial<VaultChangedPush> = {}): void =>
    push({ vaultId: 'v1', paths: ['b/a.md', 'a.md'], moved: [{ from: 'a.md', to: 'b/a.md' }], seq: 1, ...over });

  it('a clean tab follows its file and shows the text it has there', async () => {
    await editor.openFile('a.md', 'v1');
    delete files['a.md'];
    files['b/a.md'] = 'links rewritten\n';
    move();
    await vi.waitFor(() => expect(editor.docFor('v1::b/a.md')?.bufferContent).toBe('links rewritten\n'));
    expect(editor.docFor('v1::a.md')).toBeNull();
    expect(editor.docFor('v1::b/a.md')?.existsOnDisk).toBe(true);
  });

  it('a tab with unsaved text follows too, also when the push names no paths', async () => {
    await editor.openFile('a.md', 'v1');
    editor.updateBuffer('v1::a.md', 'typed\n');
    move({ paths: undefined });
    expect(editor.docFor('v1::a.md')).toBeNull();
    expect(editor.docFor('v1::b/a.md')?.bufferContent).toBe('typed\n');
  });

  it('a place another tab shows stays that tab', async () => {
    await editor.openFile('a.md', 'v1');
    editor.updateBuffer('v1::a.md', 'typed\n');
    await editor.openFile('b/a.md', 'v1');
    move();
    expect(editor.openDocs().map((doc) => doc.key)).toEqual(['v1::a.md', 'v1::b/a.md']);
  });

  it('relinking changes the links in the text as it is now, nothing else', async () => {
    await editor.openFile('c.md', 'v1');
    editor.updateBuffer('v1::c.md', '[[Old]] and what was typed meanwhile, [[Other]]\n');
    const replacements = [{ kind: 'wikilink', bracketed: false, target: 'Old', text: 'New' }] as const;
    expect(editor.relinkBuffer('v1::c.md', replacements)).toBe(true);
    expect(editor.docFor('v1::c.md')?.bufferContent).toBe('[[New]] and what was typed meanwhile, [[Other]]\n');
    expect(editor.relinkBuffer('v1::gone.md', replacements)).toBe(false);
  });
});
