import { TestBed } from '@angular/core/testing';
import type { DreyApi, NoteSaveRequest, VaultFileContent } from '../../../shared/ipc-api';
import { DocDiskSyncService } from './doc-disk-sync.service';
import { EditorService } from './editor.service';

/** A file that is not UTF-8 opens as text nothing may change, until the file on disk is UTF-8. */
describe('a tab of a file that is not UTF-8', () => {
  const KEY = 'v1::old.md';
  let service: EditorService;
  let disk: VaultFileContent;
  let saves: NoteSaveRequest[];
  let captured: string[];

  beforeEach(() => {
    disk = { content: 'Gr\ufffd\ufffde\n', modifiedMs: 100, otherEncoding: true };
    saves = [];
    captured = [];
    window.dreyApi = {
      readVaultFile: () => Promise.resolve({ ...disk }),
      saveNote: (request: NoteSaveRequest) => {
        saves.push(request);
        return Promise.reject(new Error("Error invoking remote method 'note:save': Error: Not changed: reason."));
      },
      captureNoteHistory: (_path: string, content: string) => {
        captured.push(content);
        return Promise.resolve(true);
      },
    } as Partial<DreyApi> as DreyApi;
    service = TestBed.inject(EditorService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  it('takes no typing and no rewrite, so it is never dirty and never saved', async () => {
    await service.openFile('old.md', 'v1');
    expect(service.takesNoText(KEY)).toBe(true);
    service.updateBuffer(KEY, 'typed');
    expect(await service.applyRewrite(KEY, 'rewritten')).toBe(false);
    expect(await service.applyRewrite('v1::closed.md', 'rewritten')).toBe(false);
    await service.save({ key: KEY });
    expect(service.docFor(KEY)?.bufferContent).toBe('Gr\ufffd\ufffde\n');
    expect(saves).toEqual([]);
  });

  it('leaves a tab whose text is no longer the one a rewrite was made from', async () => {
    disk = { content: 'one\n', modifiedMs: 100 };
    await service.openFile('plain.md', 'v1');
    const key = 'v1::plain.md';
    service.updateBuffer(key, 'typed\n');
    expect(await service.applyRewrite(key, 'rewritten\n', { before: 'one\n' })).toBe(false);
    expect(service.docFor(key)?.bufferContent).toBe('typed\n');
    expect(await service.applyRewrite(key, 'rewritten\n', { before: 'typed\n' })).toBe(true);
    expect(service.docFor(key)?.bufferContent).toBe('rewritten\n');
  });

  it('opens to typing again once the file was converted, and keeps no version of the damaged text', async () => {
    await service.openFile('old.md', 'v1');
    disk = { content: 'Gr\u00fc\u00dfe\n', modifiedMs: 200 };
    await TestBed.inject(DocDiskSyncService).reloadFromVaultChange('v1', ['old.md']);
    expect(service.takesNoText(KEY)).toBe(false);
    expect(service.docFor(KEY)?.bufferContent).toBe('Gr\u00fc\u00dfe\n');
    expect(captured).toEqual([]);
  });

  it('keeps the draft it was saved from: the copy has lost letters', async () => {
    const deleted: string[] = [];
    Object.assign(window.dreyApi!, {
      saveNote: (request: NoteSaveRequest) => Promise.resolve({ path: request.path, content: request.body, modifiedMs: 5 }),
      pickSavePath: () => Promise.resolve('kept.md'),
      readVaultFileIfPresent: () => Promise.resolve(null),
      deleteVaultEntries: (paths: string[]) => (deleted.push(...paths), Promise.resolve([])),
      listVaultFiles: () => Promise.resolve([]),
    });
    for (const [path, otherEncoding] of [['.drafts/old.md', true], ['.drafts/plain.md', undefined]] as const) {
      disk = { content: 'text', modifiedMs: 100, ...(otherEncoding === undefined ? {} : { otherEncoding }) };
      await service.openFile(path, 'v1');
      await service.saveAs(`v1::${path}`);
    }
    expect(deleted).toEqual(['.drafts/plain.md']);
  });

  it('shows the plain reason when a save is refused and keeps the text', async () => {
    disk = { content: 'text\n', modifiedMs: 100 };
    await service.openFile('old.md', 'v1');
    service.updateBuffer(KEY, 'edited\n');
    await service.save({ key: KEY });
    expect(service.error()).toBe('Not changed: reason.');
    expect(service.docFor(KEY)?.bufferContent).toBe('edited\n');
  });
});
